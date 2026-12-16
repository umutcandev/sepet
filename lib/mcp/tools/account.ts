import "server-only"
import { eq } from "drizzle-orm"
import { z } from "zod"

import { db, users } from "@/lib/db"
import { getSubscription, getUsageSnapshot, updateProfileName } from "@/lib/services/profile"
import { listSessions, revokeSession } from "@/lib/services/sessions"
import { listConnectedApps, revokeConnectedApps } from "@/lib/services/connected-apps"
import { getLocationContextForUser } from "@/lib/services/location"
import { METRIC_NOUNS } from "@/lib/usage/limits"
import { confirmStep } from "../confirm"
import { McpToolError, PLANS_URL } from "../errors"
import { decodeCursor, encodeCursor, idSchema, sayfaSchema, webUrl } from "../helpers"
import { defineTool } from "../tool"

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }

const dateFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Istanbul",
})

function maskEmail(email: string | null): string | null {
  if (!email) return null
  const [local, domain] = email.split("@")
  return domain ? `${local.slice(0, 2)}***@${domain}` : null
}

const METRIC_KEYS = {
  mcpLookups: "mcp_fiyat_sorgusu",
  textMessages: "asistan_mesaji",
  imageAnalyses: "gorsel_analizi",
  savedBaskets: "kayitli_sepet",
  savedReceipts: "kayitli_fis",
} as const

// ─── hesap_ozeti ───

export const hesapOzeti = defineTool({
  name: "hesap_ozeti",
  title: "Hesap özeti",
  description:
    "Kullanıcının planını, abonelik durumunu, bu dönemki kullanımını (fiyat sorguları, asistan mesajları, kayıtlı sepet ve fişler) ve konum özetini döner.",
  input: z.object({}).strict(),
  annotations: READ,
  scope: "account.read",
  limit: "read",
  run: async (_input, ctx) => {
    const [[user], sub, usage, loc] = await Promise.all([
      db
        .select({ name: users.name, email: users.email })
        .from(users)
        .where(eq(users.id, ctx.svc.userId))
        .limit(1),
      getSubscription(ctx.svc),
      getUsageSnapshot(ctx.svc),
      getLocationContextForUser(ctx.svc.userId),
    ])
    const kullanim = Object.fromEntries(
      (Object.keys(METRIC_KEYS) as Array<keyof typeof METRIC_KEYS>).map((k) => [
        METRIC_KEYS[k],
        { ad: METRIC_NOUNS[k], kullanilan: usage.metrics[k].used, limit: usage.metrics[k].limit },
      ]),
    )
    const mcp = usage.metrics.mcpLookups
    const plan = usage.plan
    return {
      data: {
        ad: user?.name ?? null,
        e_posta: maskEmail(user?.email ?? null),
        plan,
        abonelik: sub
          ? {
              durum: sub.status,
              donem: sub.interval === "year" ? "yillik" : sub.interval === "month" ? "aylik" : null,
              donem_sonu: sub.currentPeriodEnd,
              iptal_planlandi: sub.cancelAtPeriodEnd,
              odeme_gecikti: sub.status === "past_due",
            }
          : null,
        kullanim,
        yenilenme_zamani: usage.resetAt.toISOString(),
        konum: loc ? { etiket: loc.label, yaricap_km: loc.distance } : null,
        ...(plan === "free" ? { planlar_adresi: PLANS_URL } : {}),
      },
      text:
        plan === "pro"
          ? `Sepet Pro. Bu dönem ${mcp.used}/${mcp.limit} fiyat sorgusu kullanıldı; hak ${dateFmt.format(usage.resetAt)} tarihinde yenilenir.${sub?.status === "past_due" ? " Ödeme gecikmiş görünüyor." : ""}`
          : `Sepet Free. Fiyat karşılaştırma araçları Pro gerektirir; hesap, sepet, fiş ve sohbet yönetimi kullanılabilir.`,
    }
  },
})

// ─── profil_adi_guncelle ───

export const profilAdiGuncelle = defineTool({
  name: "profil_adi_guncelle",
  title: "Profil adını güncelle",
  description: "Kullanıcının Sepet'te görünen adını değiştirir (1-80 karakter).",
  input: z.object({ ad: z.string().max(120) }).strict(),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  scope: "account.write",
  limit: "write",
  run: async (input, ctx) => {
    const res = await updateProfileName(ctx.svc, input.ad)
    if (!res.ok) throw new McpToolError("gecersiz_girdi", res.error)
    return { data: { ad: res.name }, text: `Profil adı "${res.name}" olarak güncellendi.` }
  },
})

// ─── hesap_baglantisi ───

const SECTIONS = {
  abonelik: { tab: "abonelik", target: "abonelik-durumu", note: "Abonelik durumu, fatura ve iptal." },
  planlar: { tab: "abonelik", target: "pro-yukselt", note: "Plan karşılaştırması ve Pro'ya geçiş." },
  guvenlik: { tab: "hesap", target: "sifre", note: "Şifre, iki adımlı doğrulama ve geçiş anahtarları." },
  oturumlar: { tab: "hesap", target: "oturumlar", note: "Aktif cihaz oturumları." },
  bagli_uygulamalar: { tab: "uygulamalar", target: "bagli-uygulamalar", note: "Bağlı yapay zekâ uygulamaları (MCP)." },
  bagli_hesaplar: { tab: "hesap", target: "bagli-hesaplar", note: "Google ve Facebook ile giriş bağlantıları." },
  gizlilik: { tab: "gizlilik", target: "veri-disa-aktar", note: "Veri dışa aktarma ve paylaşılan bağlantılar." },
  hesap_sil: { tab: "hesap", target: "hesap-sil", note: "Hesap silme; 14 gün içinde giriş yapılırsa geri alınır." },
} as const

export const hesapBaglantisi = defineTool({
  name: "hesap_baglantisi",
  title: "Ayar sayfası bağlantısı",
  description: [
    "Güvenlik açısından kritik işlemler (şifre, iki adımlı doğrulama, geçiş anahtarı, bağlı hesaplar, hesap silme, abonelik ve ödeme, veri dışa aktarma) yalnız web'de yapılır. Bu araç ilgili ayar sayfasının bağlantısını döner; kullanıcıya bağlantıyı ver.",
  ].join("\n"),
  input: z
    .object({
      bolum: z.enum(Object.keys(SECTIONS) as [keyof typeof SECTIONS, ...Array<keyof typeof SECTIONS>]),
    })
    .strict(),
  annotations: READ,
  scope: "account.read",
  limit: "read",
  run: async (input) => {
    const s = SECTIONS[input.bolum]
    const url = webUrl(`/?ayarlar=${s.tab}&bolum=${s.target}`)
    return {
      data: { bolum: input.bolum, adres: url, aciklama: s.note },
      text: `${s.note} Bu işlem Sepet web sitesinde yapılır: ${url}`,
    }
  },
})

// ─── oturumlar ───

export const oturumlariListele = defineTool({
  name: "oturumlari_listele",
  title: "Oturumlar",
  description: "Kullanıcının açık cihaz oturumlarını (cihaz, konum, son görülme) listeler.",
  input: z.object({ sayfa: sayfaSchema }).strict(),
  annotations: READ,
  scope: "account.read",
  limit: "read",
  run: async (input, ctx) => {
    const rows = await listSessions(ctx.svc)
    const offset = decodeCursor(input.sayfa)
    const oturumlar = rows.slice(offset, offset + 20).map((r) => ({
      oturum_id: r.id,
      cihaz: r.deviceLabel,
      konum: r.locationLabel,
      acilis: r.createdAt,
      son_gorulme: r.lastSeenAt,
    }))
    return {
      data: {
        oturumlar,
        toplam: rows.length,
        sonraki_sayfa: offset + 20 < rows.length ? encodeCursor(offset + 20) : null,
      },
      text: `${rows.length} açık oturum var.`,
    }
  },
})

export const oturumKapat = defineTool({
  name: "oturum_kapat",
  title: "Oturumu kapat",
  description:
    "Bir cihaz oturumunu kapatır. İki aşamalıdır: önce onay_kodu olmadan çağır, dönen önizlemeyi kullanıcıya göster, onay alınca onay_kodu ile tekrar çağır.",
  input: z
    .object({ oturum_id: z.string().max(64), onay_kodu: z.string().max(64).optional() })
    .strict(),
  annotations: DESTRUCTIVE,
  scope: "account.write",
  limit: "write",
  run: async (input, ctx) => {
    const rows = await listSessions(ctx.svc)
    const target = rows.find((r) => r.id === input.oturum_id)
    if (!target) throw new McpToolError("bulunamadi", "Oturum bulunamadı.")
    const preview = await confirmStep(ctx, "oturum_kapat", [target.id], input.onay_kodu, {
      action: "Kapatılacak oturum",
      items: [{ id: target.id, ad: `${target.deviceLabel} · ${target.locationLabel}` }],
    })
    if (preview) return preview
    await revokeSession(ctx.svc, target.id)
    return { data: { kapatildi: true }, text: `${target.deviceLabel} oturumu kapatıldı.` }
  },
})

// ─── bağlı uygulamalar ───

export const bagliUygulamalariListele = defineTool({
  name: "bagli_uygulamalari_listele",
  title: "Bağlı uygulamalar",
  description: "Sepet hesabına bağlı yapay zekâ uygulamalarını (MCP bağlantılarını) listeler.",
  input: z.object({}).strict(),
  annotations: READ,
  scope: "account.read",
  limit: "read",
  run: async (_input, ctx) => {
    const apps = await listConnectedApps(ctx.svc)
    return {
      data: {
        uygulamalar: apps.map((a) => ({
          baglanti_id: a.id,
          ad: a.clientName,
          izinler: a.scopes,
          baglanti_tarihi: a.createdAt,
          son_kullanim: a.lastUsedAt,
          bu_ay_fiyat_sorgusu: a.monthlyLookups,
          bu_baglanti: a.id === ctx.access.grantId || undefined,
        })),
      },
      text: `${apps.length} bağlı uygulama var.`,
    }
  },
})

export const bagliUygulamayiKaldir = defineTool({
  name: "bagli_uygulamayi_kaldir",
  title: "Bağlantıyı kaldır",
  description:
    "Bir yapay zekâ uygulamasının Sepet erişimini kaldırır. Şu an kullanılan bağlantıyı kaldırırsan bu araçlar da çalışmayı durdurur. İki aşamalıdır: önce onay_kodu olmadan çağır, kullanıcı onaylayınca onay_kodu ile tekrar çağır.",
  input: z
    .object({ baglanti_id: idSchema, onay_kodu: z.string().max(64).optional() })
    .strict(),
  annotations: DESTRUCTIVE,
  scope: "account.write",
  limit: "write",
  run: async (input, ctx) => {
    const apps = await listConnectedApps(ctx.svc)
    const app = apps.find((a) => a.id === input.baglanti_id)
    if (!app) throw new McpToolError("bulunamadi", "Bağlantı bulunamadı.")
    const self = app.id === ctx.access.grantId
    const preview = await confirmStep(ctx, "bagli_uygulamayi_kaldir", [app.id], input.onay_kodu, {
      action: self ? "Kaldırılacak bağlantı (bu bağlantı)" : "Kaldırılacak bağlantı",
      items: [{ id: app.id, ad: app.clientName }],
    })
    if (preview) return preview
    await revokeConnectedApps(ctx.svc, [app.id])
    return {
      data: { kaldirildi: true, bu_baglanti: self },
      text: self
        ? `${app.clientName} bağlantısı kaldırıldı. Bu konuşmada Sepet araçları artık çalışmayacak.`
        : `${app.clientName} bağlantısı kaldırıldı.`,
    }
  },
})

export const ACCOUNT_TOOLS = [
  hesapOzeti,
  profilAdiGuncelle,
  hesapBaglantisi,
  oturumlariListele,
  oturumKapat,
  bagliUygulamalariListele,
  bagliUygulamayiKaldir,
]
