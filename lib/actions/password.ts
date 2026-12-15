"use server"

import { after } from "next/server"
import { and, count, eq, isNull, ne, sql } from "drizzle-orm"
import { z } from "zod"

import { auth } from "@/auth"
import {
  db,
  users,
  accounts,
  passwordReset,
  userSessions,
  passkeys,
} from "@/lib/db"
import {
  normalizeEmail,
  generateCode,
  generateToken,
  hashSecret,
} from "@/lib/auth/codes"
import { hashPassword, verifyPassword, passwordSchema } from "@/lib/auth/password"
// E-posta linkleri Host başlığından DEĞİL, yalnız env tabanlı SITE_URL'den üretilir
// (Host header poisoning ile sıfırlama linki zehirlenemesin).
import { absoluteUrl } from "@/lib/site"
import { revokeGrants } from "@/lib/oauth/grants"
import { sendMail } from "@/lib/email/mailer"
import {
  passwordResetEmail,
  passwordChangedEmail,
  passwordSetEmail,
  passwordSetUnverifiedEmail,
  setPasswordLinkEmail,
  socialSignInEmail,
} from "@/lib/email/templates"
import { getLinkedProvider } from "@/lib/auth/linked-provider"
import { providerLabel, type OAuthProviderId } from "@/lib/auth/providers"
import { getClientIp, checkLimit } from "@/lib/security/action-rate-limit"
import {
  emailSendLimiter,
  emailSendIpLimiter,
  codeVerifyLimiter,
  passwordChangeLimiter,
} from "@/lib/security/rate-limit"

const RESET_TTL_MS = 15 * 60 * 1000

export type ActionResult = { ok: true } | { ok: false; error: string }
// Sıfırlama/belirleme sonucu: sessionsRevoked var olan bir şifre DEĞİŞTİĞİNDE
// ya da e-postası kanıtlanmamış hesap ilk kez kanıtlandığında true olur (ilk kez
// şifre belirleyen, e-postası zaten kanıtlı sosyal giriş kullanıcısının
// oturumları düşürülmez); başarı ekranı metnini bu belirler. passkeys: o
// durumda kayıtlı geçiş anahtarı sayısı (bkz. countPasskeys). identitiesReset:
// kanıtsız dönemde eklenmiş giriş yolları kaldırıldı (bkz. applyReset).
export type ResetResult =
  | {
      ok: true
      sessionsRevoked: boolean
      passkeys: number
      identitiesReset: boolean
    }
  | { ok: false; error: string }

// Şifre değişikliği geçiş anahtarlarını SİLMEZ (kullanıcı kendi anahtarlarını
// kaybetmesin). Ama ele geçirme sonrası şifresini değiştiren kullanıcı,
// saldırganın eklediği bir anahtarı da kaldırmalı: sayı, başarı ekranında
// "tanımadığın anahtar varsa sil" uyarısı göstermek için döner.
async function countPasskeys(userId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(passkeys)
    .where(eq(passkeys.userId, userId))
  return row?.n ?? 0
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const emailField = z
  .string()
  .trim()
  .min(3, "E-posta gerekli.")
  .max(254, "E-posta çok uzun.")
  .regex(EMAIL_RE, "Geçerli bir e-posta gir.")

// ─── Şifremi unuttum (durumdan bağımsız aynı yanıt) ───
export async function forgotPasswordAction(input: {
  email: string
}): Promise<ActionResult> {
  const parsed = emailField.safeParse(input?.email)
  // Geçersiz e-posta bile jenerik ok döner (enumeration yok); ama boşsa erken çık.
  if (!parsed.success) return { ok: true }
  const email = normalizeEmail(parsed.data)
  const ip = await getClientIp()

  for (const check of [
    await checkLimit(emailSendIpLimiter, ip),
    await checkLimit(emailSendLimiter, email),
  ]) {
    if (!check.ok) return check
  }

  // Hesap durumuna göre iş miktarı değişiyor (şifreli: DELETE + INSERT,
  // sosyal: sağlayıcı sorgusu, yok: hiçbiri). Yanıt bu işi beklese süre
  // farkından e-postanın kayıtlı olup olmadığı ve türü okunabilirdi → tamamı
  // yanıttan SONRA çalışır (after; Vercel bitmesini bekler).
  after(async () => {
    const [user] = await db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.email, email))
      .limit(1)

    const loginUrl = absoluteUrl("/")

    if (user && user.passwordHash) {
      // Sıfırlama yalnız link (token) ile; code artık maile konmaz, sadece
      // codeHash notNull kısıtını doldurmak için üretilir.
      const code = generateCode()
      const token = generateToken()
      const expiresAt = new Date(Date.now() + RESET_TTL_MS)
      // Tek aktif satır: öncekileri sil, yenisini ekle.
      await db.delete(passwordReset).where(eq(passwordReset.userId, user.id))
      await db.insert(passwordReset).values({
        userId: user.id,
        codeHash: hashSecret(code),
        tokenHash: hashSecret(token),
        expiresAt,
      })
      const url = absoluteUrl(`/sifre-sifirla?token=${encodeURIComponent(token)}`)
      void sendMail({ to: email, ...passwordResetEmail({ url }) })
    } else if (user) {
      // Sosyal giriş (şifresi yok): sıfırlama değil, yönlendirme bilgisi. Hangi
      // sağlayıcıyla girdiğini yazabilmek için accounts'tan okunur.
      const label = providerLabel(await getLinkedProvider(user.id))
      void sendMail({
        to: email,
        ...socialSignInEmail({ loginUrl, providerLabel: label }),
      })
    }
  })

  // Kullanıcı yoksa hiçbir şey; her durumda:
  return { ok: true }
}

// ─── Şifreyi sıfırla: e-postadaki link token'ı + yeni şifre ───
export async function resetPasswordAction(input: {
  token?: string
  newPassword: string
}): Promise<ResetResult> {
  const pw = passwordSchema.safeParse(input?.newPassword)
  if (!pw.success) {
    return { ok: false, error: pw.error.issues[0]?.message ?? "Geçersiz şifre." }
  }
  const newPassword = pw.data

  const token = typeof input?.token === "string" ? input.token : ""
  if (!token) return { ok: false, error: "Bağlantı geçersiz ya da süresi dolmuş." }

  // İki eksen: token başına + IP başına (token-anahtarlı limit tek başına
  // cross-token taramada her tahmine taze bucket açar; IP ekseni bunu kapatır).
  const ip = await getClientIp()
  for (const check of [
    await checkLimit(codeVerifyLimiter, `reset:${hashSecret(token)}`),
    await checkLimit(codeVerifyLimiter, `reset:ip:${ip}`),
  ]) {
    if (!check.ok) return check
  }

  // Tek kullanım atomik: satır okunurken tüketilir (DELETE … RETURNING). Önce
  // okuyup sonra silmek, aynı token'la eşzamanlı iki isteğin ikisinin de
  // geçmesine izin veriyordu.
  const [row] = await db
    .delete(passwordReset)
    .where(eq(passwordReset.tokenHash, hashSecret(token)))
    .returning({
      userId: passwordReset.userId,
      expiresAt: passwordReset.expiresAt,
    })

  if (!row) return { ok: false, error: "Bağlantı geçersiz ya da süresi dolmuş." }
  if (row.expiresAt.getTime() < Date.now()) {
    return { ok: false, error: "Bağlantının süresi doldu. Yeni bağlantı iste." }
  }
  return applyReset(row.userId, newPassword)
}

// Şifreyi güncelle, reset satırlarını sil, bildirim gönder. Var olan bir şifre
// DEĞİŞİYORSA (olası ele geçirme senaryosu) tüm cihaz oturumları da düşürülür
// (60 sn içinde); şifresiz hesaba İLK şifre belirlemede eski şifre olmadığı
// için oturumlar korunur ve daha yumuşak bir bildirim gider.
//
// İstisna: e-postası henüz KANITLANMAMIŞ satır (ör. Facebook ile açılmış;
// Facebook'un döndürdüğü adres sahiplik kanıtı değil). Bağlantı posta kutusuna
// gitti ve kullanıldı: şifreyi koyan kişi adresin sahibidir, ama satırı açan ve
// kanıtsız dönemde ona giriş yolu ekleyen kişi başkası olabilir (adresi iddia
// edip satırı önden açan saldırgan, bağlantıyı da kendisi istettirir). Sahip bu
// satırı devralırken o dönemden kalan her şey düşürülür: tüm oturumlar, OAuth
// bağlantıları ve geçiş anahtarları. Gerçek sahip bunları Ayarlar'dan yeniden
// bağlayabilir.
async function applyReset(
  userId: string,
  newPassword: string,
): Promise<ResetResult> {
  const [before] = await db
    .select({
      email: users.email,
      passwordHash: users.passwordHash,
      emailVerified: users.emailVerified,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!before) return { ok: false, error: "Bağlantı geçersiz ya da süresi dolmuş." }
  const hadPassword = before.passwordHash != null
  const firstProof = before.emailVerified == null

  const passwordHash = await hashPassword(newPassword)
  await db
    .update(users)
    .set({
      passwordHash,
      passwordUpdatedAt: new Date(),
      // Bağlantı hesabın posta kutusuna gitti ve kullanıldı: e-posta sahipliği
      // kanıtlandı (bkz. lib/auth/oauth-link.ts isUnverifiedLinkTarget).
      emailVerified: sql`COALESCE(${users.emailVerified}, now())`,
    })
    .where(eq(users.id, userId))

  if (hadPassword || firstProof) {
    await db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(
        and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt)),
      )
    // Şifre sıfırlandı: bağlı uygulamalara verilen izinler de düşer.
    await revokeGrants(userId, "all", "password_reset")
  }
  if (firstProof) {
    await db.delete(accounts).where(eq(accounts.userId, userId))
    await db.delete(passkeys).where(eq(passkeys.userId, userId))
  }

  await db.delete(passwordReset).where(eq(passwordReset.userId, userId))

  if (before.email) {
    void sendMail({
      to: before.email,
      ...(firstProof
        ? passwordSetUnverifiedEmail()
        : hadPassword
          ? passwordChangedEmail()
          : passwordSetEmail()),
    })
  }
  return {
    ok: true,
    sessionsRevoked: hadPassword || firstProof,
    passkeys: hadPassword && !firstProof ? await countPasskeys(userId) : 0,
    identitiesReset: firstProof,
  }
}

// ─── Ayarlar > Güvenlik ───

// Güvenlik grubu durumu: şifresi var mı, 2FA açık mı (panel bunlara göre çizilir).
export async function getSecurityStateAction(): Promise<{
  hasPassword: boolean
  twoFactorEnabled: boolean
  provider: OAuthProviderId | null
} | null> {
  const session = await auth()
  if (!session?.user?.id) return null
  const [rows, provider] = await Promise.all([
    db
      .select({
        passwordHash: users.passwordHash,
        totpEnabled: users.totpEnabled,
      })
      .from(users)
      .where(eq(users.id, session.user.id))
      .limit(1),
    getLinkedProvider(session.user.id),
  ])
  const u = rows[0]
  if (!u) return null
  return {
    hasPassword: u.passwordHash != null,
    twoFactorEnabled: u.totpEnabled,
    provider,
  }
}

// Şifresi olan kullanıcı için: mevcut şifreyi doğrula, güncelle, bu cihaz HARİÇ
// tüm oturumları düşür, bildirim gönder. passkeys: uyarı için (bkz.
// countPasskeys).
export async function changePasswordAction(input: {
  currentPassword: string
  newPassword: string
}): Promise<
  { ok: true; passkeys: number; appsRevoked: number } | { ok: false; error: string }
> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "Oturum bulunamadı." }
  const uid = session.user.id

  const pw = passwordSchema.safeParse(input?.newPassword)
  if (!pw.success) {
    return { ok: false, error: pw.error.issues[0]?.message ?? "Geçersiz şifre." }
  }
  const limit = await checkLimit(passwordChangeLimiter, uid)
  if (!limit.ok) return limit

  const [u] = await db
    .select({ email: users.email, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, uid))
    .limit(1)
  if (!u || !u.passwordHash) {
    return { ok: false, error: "Bu hesabın bir şifresi yok." }
  }
  const currentPassword =
    typeof input?.currentPassword === "string" ? input.currentPassword : ""
  const ok = await verifyPassword(u.passwordHash, currentPassword)
  if (!ok) return { ok: false, error: "Mevcut şifren hatalı." }

  const passwordHash = await hashPassword(pw.data)
  await db
    .update(users)
    .set({ passwordHash, passwordUpdatedAt: new Date() })
    .where(eq(users.id, uid))

  // Bu cihaz (session.sid) HARİÇ tüm oturumları düşür.
  const conditions = [
    eq(userSessions.userId, uid),
    isNull(userSessions.revokedAt),
  ]
  if (session.sid) conditions.push(ne(userSessions.id, session.sid))
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(and(...conditions))
  // Değişiklikten önce istenmiş bir sıfırlama bağlantısı hâlâ geçerli olmasın.
  await db.delete(passwordReset).where(eq(passwordReset.userId, uid))
  // Hesap ele geçirilmiş olabilir: saldırganın bağladığı uygulama da düşsün.
  const appsRevoked = await revokeGrants(uid, "all", "password_reset")

  if (u.email) void sendMail({ to: u.email, ...passwordChangedEmail() })
  return { ok: true, passkeys: await countPasskeys(uid), appsRevoked }
}

// Şifresiz sosyal giriş hesabı (passwordHash IS NULL) için şifre belirleme bağlantısı iste.
// "Şifremi unuttum" ile aynı altyapı: password_reset satırı + /sifre-sifirla
// linki; kullanıcı şifreyi o sayfada belirler (diyalogda kod/form yok).
export async function requestSetPasswordLinkAction(): Promise<ActionResult> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "Oturum bulunamadı." }
  const uid = session.user.id

  const [u] = await db
    .select({ email: users.email, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, uid))
    .limit(1)
  if (!u || !u.email) return { ok: false, error: "Oturum bulunamadı." }
  if (u.passwordHash) {
    return { ok: false, error: "Hesabının zaten bir şifresi var." }
  }
  const email = normalizeEmail(u.email)
  const ip = await getClientIp()
  for (const check of [
    await checkLimit(emailSendIpLimiter, ip),
    await checkLimit(emailSendLimiter, email),
  ]) {
    if (!check.ok) return check
  }

  // codeHash yalnız notNull kısıtı için üretilir; e-postada kod yok, yalnız link.
  const code = generateCode()
  const token = generateToken()
  const expiresAt = new Date(Date.now() + RESET_TTL_MS)

  // Tek aktif satır: öncekileri sil, yenisini ekle (forgot ile aynı desen).
  await db.delete(passwordReset).where(eq(passwordReset.userId, uid))
  await db.insert(passwordReset).values({
    userId: uid,
    codeHash: hashSecret(code),
    tokenHash: hashSecret(token),
    expiresAt,
  })

  const url = absoluteUrl(`/sifre-sifirla?token=${encodeURIComponent(token)}`)
  void sendMail({ to: email, ...setPasswordLinkEmail({ url }) })
  return { ok: true }
}
