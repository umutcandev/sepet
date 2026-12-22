import { timingSafeEqual } from "node:crypto"
import { NextResponse } from "next/server"
import { and, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm"

import {
  db,
  users,
  receipts,
  conversations,
  conversationMessages,
  contentReports,
  emailVerification,
  passwordReset,
  pendingLogin,
  userSessions,
  mcpCallLogs,
  oauthClients,
  oauthGrants,
  oauthTokens,
} from "@/lib/db"
import { deletePolarCustomer } from "@/lib/polar/account"
import {
  deleteObjectsByKeys,
  deleteUserStorage,
  listObjectsPage,
  publicUrlForKey,
} from "@/lib/storage/r2"
import { redis } from "@/lib/redis"
import { DCR_UNUSED_TTL_DAYS } from "@/lib/oauth/config"
import { purgeExpiredTokens } from "@/lib/oauth/tokens"

export const runtime = "nodejs"
export const maxDuration = 60

const DAY_MS = 24 * 60 * 60 * 1000
// Arşivlenen hesaplar bu kadar gün sonra kalıcı silinir.
const GRACE_DAYS = 14
const SESSION_RETENTION_DAYS = 90

// ─── Yetim fiş görseli ve avatar temizliği ───
// /api/receipts/upload görseli R2'ye yazar, ama kullanıcı hiç göndermeden
// vazgeçerse hiçbir yerde referansı olmaz ve nesne sonsuza dek kalır.
//
// DİKKAT — iki ayrı referans yolu var, ikisi de korunmalı:
//   1. `receipts.imageR2Key` — kullanıcı "Fişi Kaydet" dedi.
//   2. `conversation_message.parts` — kullanıcı kaydetmedi AMA görsel sohbete
//      gömülü (yüklenen dosya part'ı + analyzeImage tool çıktısı). Sohbet
//      yeniden açıldığında render edilir; silinirse geçmişte kırık görsel kalır.
// Yalnızca İKİSİNDE DE geçmeyen key silinir.
const ORPHAN_MIN_AGE_MS = 7 * 24 * 60 * 60 * 1000

// Cron'un 60 sn bütçesi içinde kalmak için tarama sayfa sayfa yapılır; imleç
// Redis'te tutulur ve bir sonraki çalıştırma kaldığı yerden devam eder. Liste
// bitince imleç silinir → ertesi gün baştan tarar.
const ORPHAN_CURSOR_KEYS = {
  "receipts/": "cron:receipts:orphan-cursor",
  "avatars/": "cron:avatars:orphan-cursor",
} as const
const ORPHAN_CURSOR_TTL = 60 * 60 * 24 * 7
const ORPHAN_PAGES_PER_RUN = 3
const ORPHAN_PAGE_SIZE = 1000
// Sohbet referansı kontrolü aday başına maliyetli; gerçek yetim sayısı
// pratikte küçük olduğundan bu tavan yalnızca patolojik durumda devreye girer.
const ORPHAN_MAX_CHECKS_PER_RUN = 200

/** `receipts/{userId}/{dosya}` → userId. Beklenmeyen biçimde null. */
function userIdFromReceiptKey(key: string): string | null {
  const parts = key.split("/")
  return parts.length >= 3 && parts[0] === "receipts" && parts[1] ? parts[1] : null
}

/**
 * Verilen key'lerden `conversation_message.parts` içinde GEÇENLERİ döndürür.
 * Sorgu tek bir kullanıcının sohbetleriyle sınırlıdır (conversation.userId →
 * conversationId indeksleri üzerinden) ve gerçek yetimlerde hiç satır dönmez —
 * yani yaygın durumda ucuzdur.
 */
async function keysReferencedInConversations(
  userId: string,
  keys: string[],
): Promise<Set<string>> {
  const rows = await db
    .select({ parts: conversationMessages.parts })
    .from(conversationMessages)
    .innerJoin(
      conversations,
      eq(conversations.id, conversationMessages.conversationId),
    )
    .where(
      and(
        eq(conversations.userId, userId),
        or(
          ...keys.map(
            (k) => sql`${conversationMessages.parts}::text LIKE ${`%${k}%`}`,
          ),
        ),
      ),
    )

  if (rows.length === 0) return new Set()
  const blob = rows.map((r) => JSON.stringify(r.parts)).join("\n")
  return new Set(keys.filter((k) => blob.includes(k)))
}

/**
 * Bir R2 key sayfasını DB ile karşılaştırıp yetimleri siler. Önce ucuz olan
 * `receipts` kontrolü (tek indeksli IN sorgusu), kalan adaylar için kullanıcı
 * bazında sohbet kontrolü yapılır.
 */
async function deleteOrphansIn(keys: string[]): Promise<number> {
  if (keys.length === 0) return 0

  // 1) Kaydedilmiş fişler.
  const referenced = new Set<string>()
  for (let i = 0; i < keys.length; i += 500) {
    const rows = await db
      .select({ key: receipts.imageR2Key })
      .from(receipts)
      .where(inArray(receipts.imageR2Key, keys.slice(i, i + 500)))
    for (const r of rows) if (r.key) referenced.add(r.key)
  }

  // 2) Sohbete gömülü görseller — yalnızca 1'de eşleşmeyen adaylar için.
  const candidates = keys
    .filter((k) => !referenced.has(k))
    .slice(0, ORPHAN_MAX_CHECKS_PER_RUN)
  if (candidates.length === 0) return 0

  const byUser = new Map<string, string[]>()
  for (const key of candidates) {
    const uid = userIdFromReceiptKey(key)
    // Biçimi tanınmayan key'e dokunma — sahibini doğrulayamıyoruz.
    if (!uid) continue
    const list = byUser.get(uid)
    if (list) list.push(key)
    else byUser.set(uid, [key])
  }

  const orphans: string[] = []
  for (const [uid, userKeys] of byUser) {
    const inChat = await keysReferencedInConversations(uid, userKeys)
    for (const k of userKeys) if (!inChat.has(k)) orphans.push(k)
  }

  await deleteObjectsByKeys(orphans)
  return orphans.length
}

// Avatarın tek referansı users.customImage: yüklenip hiç ayarlanmayan ya da
// yarıda bırakılan (uygulamada complete sonrası /me/avatar çağrılmayan) nesne.
async function deleteOrphanAvatarsIn(keys: string[]): Promise<number> {
  if (keys.length === 0) return 0
  const used = new Set<string>()
  for (let i = 0; i < keys.length; i += 500) {
    const urls = keys.slice(i, i + 500).map(publicUrlForKey)
    const rows = await db
      .select({ url: users.customImage })
      .from(users)
      .where(inArray(users.customImage, urls))
    for (const r of rows) if (r.url) used.add(r.url)
  }
  const orphans = keys.filter((k) => !used.has(publicUrlForKey(k)))
  await deleteObjectsByKeys(orphans)
  return orphans.length
}

async function sweepOrphans(
  prefix: "receipts/" | "avatars/",
  deleteIn: (keys: string[]) => Promise<number>,
): Promise<{ scanned: number; deleted: number }> {
  const cursorKey = ORPHAN_CURSOR_KEYS[prefix]
  let cursor = (await redis.get<string>(cursorKey)) ?? undefined
  const cutoff = Date.now() - ORPHAN_MIN_AGE_MS
  let scanned = 0
  let deleted = 0

  for (let page = 0; page < ORPHAN_PAGES_PER_RUN; page++) {
    const { objects, nextStartAfter } = await listObjectsPage({
      prefix,
      startAfter: cursor,
      maxKeys: ORPHAN_PAGE_SIZE,
    })
    scanned += objects.length

    // Yaşı bilinmeyen (LastModified yok) nesneye dokunma — güvenli taraf.
    const candidates = objects
      .filter((o) => o.lastModified != null && o.lastModified.getTime() < cutoff)
      .map((o) => o.key)
    deleted += await deleteIn(candidates)

    if (!nextStartAfter) {
      await redis.del(cursorKey)
      return { scanned, deleted }
    }
    cursor = nextStartAfter
  }

  await redis.set(cursorKey, cursor, { ex: ORPHAN_CURSOR_TTL })
  return { scanned, deleted }
}

export async function GET(req: Request) {
  // Vercel Schedules, CRON_SECRET set edilmişse Authorization: Bearer <secret>
  // başlığını otomatik gönderir. Secret yoksa uç kapalıdır.
  const secret = process.env.CRON_SECRET
  if (!secret) {
    return NextResponse.json({ error: "not_configured" }, { status: 500 })
  }
  // Sabit zamanlı karşılaştırma: yanıt süresi sırrın önekini ele vermesin.
  const given = Buffer.from(req.headers.get("authorization") ?? "")
  const expected = Buffer.from(`Bearer ${secret}`)
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  // Süresi dolmuş tek kullanımlık auth token'ları temizle (hijyen; okuma zaten
  // süre kontrolü yapar, bunlar yalnız satır biriktirmesini önler).
  const now = new Date()
  await db.delete(emailVerification).where(lt(emailVerification.expiresAt, now))
  await db.delete(passwordReset).where(lt(passwordReset.expiresAt, now))
  await db.delete(pendingLogin).where(lt(pendingLogin.expiresAt, now))

  // Kapatılmış ya da JWT ömrünü (30 gün) çoktan aşmış oturum satırları. Süre,
  // seenFromIp'in "bilinen IP" hafızası için tutulur; gizlilik metninde yazar.
  const sessionCutoff = new Date(Date.now() - SESSION_RETENTION_DAYS * DAY_MS)
  await db
    .delete(userSessions)
    .where(
      or(
        lt(userSessions.revokedAt, sessionCutoff),
        lt(userSessions.lastSeenAt, sessionCutoff),
      ),
    )

  // MCP: süresi dolmuş token'lar, 90 günü geçen çağrı metrikleri, 30 gündür
  // kullanılmayan DCR istemcileri ve 90 gün önce kapatılmış izinler.
  try {
    await purgeExpiredTokens()
    await db.delete(mcpCallLogs).where(lt(mcpCallLogs.createdAt, sessionCutoff))
    const dcrCutoff = new Date(Date.now() - DCR_UNUSED_TTL_DAYS * DAY_MS)
    await db
      .delete(oauthClients)
      .where(
        and(
          eq(oauthClients.kind, "dcr"),
          lt(oauthClients.createdAt, dcrCutoff),
          or(isNull(oauthClients.lastUsedAt), lt(oauthClients.lastUsedAt, dcrCutoff)),
          sql`NOT EXISTS (SELECT 1 FROM ${oauthGrants} WHERE ${oauthGrants.clientId} = ${oauthClients.clientId} AND ${oauthGrants.revokedAt} IS NULL)`,
        ),
      )
    // Canlı token'ı kalmamış ve 60 gündür kullanılmayan izin 10'luk sınırı doldurmasın.
    const nowIso = new Date().toISOString()
    const idleIso = new Date(Date.now() - 60 * DAY_MS).toISOString()
    const expired = await db
      .update(oauthGrants)
      .set({ revokedAt: new Date(), revokedReason: "expired" })
      .where(
        and(
          isNull(oauthGrants.revokedAt),
          sql`coalesce(${oauthGrants.lastUsedAt}, ${oauthGrants.createdAt}) < ${idleIso}`,
          sql`NOT EXISTS (SELECT 1 FROM ${oauthTokens} WHERE ${oauthTokens.grantId} = ${oauthGrants.id} AND ${oauthTokens.expiresAt} > ${nowIso})`,
        ),
      )
      .returning({ sessionId: oauthGrants.sessionId })
    // Uygulama girişi: oturumu Oturumlar listesinde açık kalmasın.
    const appSessions = expired.flatMap((g) => (g.sessionId ? [g.sessionId] : []))
    if (appSessions.length > 0) {
      await db
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(and(inArray(userSessions.id, appSessions), isNull(userSessions.revokedAt)))
    }
    await db.delete(oauthGrants).where(lt(oauthGrants.revokedAt, sessionCutoff))
  } catch (err) {
    console.error("[cron/purge-archived] mcp cleanup failed", err)
  }

  // Yanıt bildirimleri de 90 gün saklanır.
  try {
    await db.delete(contentReports).where(lt(contentReports.createdAt, sessionCutoff))
  } catch (err) {
    console.error("[cron/purge-archived] report cleanup failed", err)
  }

  const cutoff = new Date(Date.now() - GRACE_DAYS * DAY_MS)
  const rows = await db
    .select({ id: users.id, polarCustomerId: users.polarCustomerId })
    .from(users)
    .where(and(isNotNull(users.archivedAt), lt(users.archivedAt, cutoff)))

  let purged = 0
  for (const u of rows) {
    try {
      // Polar başarısızsa kullanıcı silinmez, ertesi gün yeniden denenir:
      // aksi halde Polar'daki kaydı eşleyecek kimlik kalmazdı.
      await deletePolarCustomer(u.id, u.polarCustomerId)
      // Önce R2 nesneleri (avatar + fişler), sonra DB satırı; users silinince
      // accounts/session/user_session/receipts/baskets/conversations/usage
      // cascade ile temizlenir.
      await deleteUserStorage(u.id)
      await db.delete(users).where(eq(users.id, u.id))
      purged++
    } catch (err) {
      console.error("[cron/purge-archived] failed for", u.id, err)
    }
  }

  // Hesap purge'ünden SONRA çalışır: silinen hesapların nesneleri
  // deleteUserStorage ile zaten gitti, burada gereksiz yere taranmazlar.
  // Tarama hata verirse cron'un asıl işi (hesap purge) başarılı sayılmalı.
  const orphans = { scanned: 0, deleted: 0 }
  for (const [prefix, deleteIn] of [
    ["receipts/", deleteOrphansIn],
    ["avatars/", deleteOrphanAvatarsIn],
  ] as const) {
    try {
      const r = await sweepOrphans(prefix, deleteIn)
      orphans.scanned += r.scanned
      orphans.deleted += r.deleted
    } catch (err) {
      console.error(`[cron/purge-archived] yetim ${prefix} taraması başarısız`, err)
    }
  }

  return NextResponse.json({
    scanned: rows.length,
    purged,
    orphanObjectsScanned: orphans.scanned,
    orphanObjectsDeleted: orphans.deleted,
  })
}
