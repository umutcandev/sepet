import NextAuth, { CredentialsSignin } from "next-auth"
import Credentials from "next-auth/providers/credentials"
import Google from "next-auth/providers/google"
import Facebook from "next-auth/providers/facebook"
import { DrizzleAdapter } from "@auth/drizzle-adapter"
import type { Adapter } from "next-auth/adapters"
import { and, eq, sql } from "drizzle-orm"
import {
  db,
  users,
  accounts,
  sessions,
  verificationTokens,
  userSessions,
  pendingLogin,
} from "@/lib/db"
import { authConfig } from "./auth.config"
import { readRequestDeviceInfo } from "@/lib/auth/device"
import { normalizeEmail, hashSecret } from "@/lib/auth/codes"
import { dummyHash, verifyPassword } from "@/lib/auth/password"
import {
  decryptSecret,
  verifyTotp,
  claimTotpStep,
  consumeRecoveryCode,
} from "@/lib/auth/totp"
import { verifyAssertion } from "@/lib/auth/webauthn"
import { grantSudo } from "@/lib/auth/sudo"
import {
  authorizeInSessionLink,
  beginLinkTwoFactor,
  completeLinkTwoFactor,
  isUnverifiedLinkTarget,
  takeLinkedSession,
} from "@/lib/auth/oauth-link"
import { clearSessionCookies, hasSessionCookie } from "@/lib/auth/session-cookie"
import {
  allowLink,
  assertLinkAllowed,
  markUserCreated,
} from "@/lib/auth/link-guard"
import { isOAuthProviderId, OAUTH_PROVIDER_LABELS } from "@/lib/auth/providers"
import { sendMail } from "@/lib/email/mailer"
import { accountLinkedEmail } from "@/lib/email/templates"
import {
  codeGuessDailyLimiter,
  credentialsAccountLimiter,
  credentialsLoginLimiter,
  passkeyLoginLimiter,
  twoFactorUserLimiter,
} from "@/lib/security/rate-limit"
import { getClientIp } from "@/lib/security/action-rate-limit"
import { sanitizeCallback } from "@/lib/auth/callback"
import { cookies } from "next/headers"

// Bu hesaba bu IP'den daha önce giriş yapılmış mı (kapatılmış oturumlar dahil).
// Başarısız deneme tavanı dolunca sahibi bilinen IP'sinden girebilsin diye.
async function seenFromIp(userId: string, ip: string): Promise<boolean> {
  if (!ip || ip === "anon") return false
  const [row] = await db
    .select({ id: userSessions.id })
    .from(userSessions)
    .where(and(eq(userSessions.userId, userId), eq(userSessions.ip, ip)))
    .limit(1)
  return Boolean(row)
}

// Revoke kontrolü her istekte değil, en fazla bu aralıkla bir kez DB'ye gider.
const SID_CHECK_INTERVAL_MS = 60_000

// signIn callback'inin ara yönlendirmeleri (2FA, hata) girişin dönüş adresini taşısın:
// uygulama girişi (/oauth/authorize) ana sayfada kalmasın.
async function withReturnTo(path: string): Promise<string> {
  const jar = await cookies()
  const raw =
    jar.get("__Secure-authjs.callback-url")?.value ?? jar.get("authjs.callback-url")?.value
  if (!raw) return path
  let back = "/"
  try {
    const u = new URL(raw, "http://local")
    back = sanitizeCallback(`${u.pathname}${u.search}`)
  } catch {
    return path
  }
  if (back === "/") return path
  const sep = path.includes("?") ? "&" : "?"
  return `${path}${sep}callbackUrl=${encodeURIComponent(back)}`
}

// Facebook Graph API sürümü. @auth/core'un yerleşik Facebook provider'ı v19.0'a
// sabitlenmiş durumda ve v19.0 21.05.2026'da EXPIRE OLDU — bu yüzden aşağıda
// authorization/token/userinfo uçlarının üçü de override ediliyor. Meta her
// sürümü çıkışından en az 2 yıl yaşatıyor; v25.0 (18.02.2026) → ~Şubat 2028.
// O tarihten önce buradan güncelle, başka yerde sürüm tutulmuyor.
const FACEBOOK_GRAPH_VERSION = "v25.0"

// ─── Credentials hata sınıfları ───
// NextAuth beta.31: authorize içinde CredentialsSignin türevi fırlatılır; action
// tarafında AuthError yakalanıp `error.code` okunur (bkz. lib/actions). Kodlar
// Türkçe kullanıcı mesajlarına action'larda eşlenir (enumeration yok).
export class InvalidCredentialsError extends CredentialsSignin {
  code = "invalid_credentials"
}
export class TwoFactorRequiredError extends CredentialsSignin {
  code = "2fa_required"
}
export class TwoFactorInvalidError extends CredentialsSignin {
  code = "2fa_invalid"
}
export class PendingExpiredError extends CredentialsSignin {
  code = "pending_expired"
}
export class RateLimitedError extends CredentialsSignin {
  code = "rate_limited"
}
export class PasskeyInvalidError extends CredentialsSignin {
  code = "passkey_invalid"
}
export class PasskeyUnknownError extends CredentialsSignin {
  code = "passkey_unknown"
}
export class PasskeyExpiredError extends CredentialsSignin {
  code = "passkey_expired"
}

// Geçiş anahtarı yanıtı form alanı olarak JSON string gelir; makul üst sınır.
const MAX_PASSKEY_PAYLOAD = 64 * 1024

// Geçiş anahtarıyla giriş (Credentials provider "passkey"). authorize kendi
// başına yeterli olmalı: /api/auth/callback/passkey'e doğrudan POST da atılabilir.
// Challenge tüketimi, kimlik bilgisi araması, imza + UV doğrulaması ve sayaç
// güncellemesi verifyAssertion'da (lib/auth/webauthn.ts).
//
// TOTP BİLEREK SORULMAZ: UV (biyometri/PIN) zorunlu doğrulanmış bir geçiş
// anahtarı zaten iki faktörlü ve oltalamaya dayanıklıdır (cihaz + biyometri/PIN;
// NIST 800-63B AAL2, GitHub ile aynı duruş). UV'siz imza verifyAssertion'da reddedilir.
async function authorizePasskey(raw: string) {
  let parsed: unknown = null
  if (raw && raw.length <= MAX_PASSKEY_PAYLOAD) {
    try {
      parsed = JSON.parse(raw)
    } catch {
      parsed = null
    }
  }

  // Kimlik bilgisi başına yumuşak tavan (IP ekseni passkeyLoginAction'da).
  // Yalnız challenge'ı geçerli olup imzası tutmayan denemeler ("invalid")
  // sayılır; burada yalnız okunur. Önceden sayılsaydı credential ID'yi bilen
  // biri challenge'sız/biçimsiz isteklerle kovayı doldurup sahibinin girişini
  // kilitleyebilirdi.
  const credentialId = (parsed as { id?: unknown } | null)?.id
  const credKey =
    typeof credentialId === "string" && credentialId.length <= 2048
      ? `cred:${credentialId}`
      : null
  if (
    credKey &&
    (await passkeyLoginLimiter.getRemaining(credKey)).remaining <= 0
  ) {
    throw new RateLimitedError()
  }

  const result = await verifyAssertion(parsed, "login")
  if (!result.ok) {
    if (result.code === "expired") throw new PasskeyExpiredError()
    if (result.code === "unknown") throw new PasskeyUnknownError()
    if (result.code === "invalid" && credKey) {
      await passkeyLoginLimiter.limit(credKey)
    }
    throw new PasskeyInvalidError()
  }

  const [u] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      image: users.image,
    })
    .from(users)
    .where(eq(users.id, result.userId))
    .limit(1)
  if (!u) throw new PasskeyUnknownError()
  // passkeyId jwt callback'te oturum kaydına yazılır: anahtar silinince o
  // oturum da kapanır (bkz. deletePasskeyAction).
  return { ...u, passkeyId: result.passkeyId }
}

// 2FA ön-doğrulama (authorize şekil 2). Duruş: pending_login tek kullanımlık,
// attempts DB'de cap'li (5), TTL 5 dk; TOTP window:1 + totpLastUsedStep atomik
// replay koruması; recovery kod atomik tek tüketim. 3. adım (pending DELETE)
// başarana dek hiçbir session cookie yazılmaz.
async function authorizeTwoFactor(
  pendingTokenRaw: string,
  otp: string,
  recoveryCode: string,
) {
  const tokenHash = hashSecret(pendingTokenRaw)

  // Atomik attempts++ RETURNING (neon-http transaction yok; tek statement).
  const [pending] = await db
    .update(pendingLogin)
    .set({ attempts: sql`${pendingLogin.attempts} + 1` })
    .where(eq(pendingLogin.tokenHash, tokenHash))
    .returning({
      id: pendingLogin.id,
      userId: pendingLogin.userId,
      expiresAt: pendingLogin.expiresAt,
      attempts: pendingLogin.attempts,
    })

  if (!pending) throw new PendingExpiredError()
  if (pending.attempts > 5 || pending.expiresAt.getTime() < Date.now()) {
    await db.delete(pendingLogin).where(eq(pendingLogin.id, pending.id))
    throw new PendingExpiredError()
  }
  if (!(await twoFactorUserLimiter.limit(pending.userId)).success) {
    throw new RateLimitedError()
  }
  // Günlük tahmin tavanı (bkz. codeGuessDailyLimiter). Yalnız YANLIŞ kodlar
  // sayılır (aşağıda): başarılı girişler meşru kullanıcının günlük hakkını
  // yemesin. Burada yalnız okunur.
  const dailyKey = `2fa:${pending.userId}`
  if ((await codeGuessDailyLimiter.getRemaining(dailyKey)).remaining <= 0) {
    throw new RateLimitedError()
  }

  const [u] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      image: users.image,
      totpEnabled: users.totpEnabled,
      totpSecretEnc: users.totpSecretEnc,
      totpLastUsedStep: users.totpLastUsedStep,
    })
    .from(users)
    .where(eq(users.id, pending.userId))
    .limit(1)

  if (!u || !u.totpEnabled || !u.totpSecretEnc) {
    await db.delete(pendingLogin).where(eq(pendingLogin.id, pending.id))
    throw new PendingExpiredError()
  }

  let verified = false
  if (otp) {
    const step = verifyTotp(decryptSecret(u.totpSecretEnc), otp)
    // Atomik adım talebi (claimTotpStep): aynı kod ikinci kez oynatılamaz.
    if (step !== null && (await claimTotpStep(u.id, step))) verified = true
  } else if (recoveryCode) {
    // Atomik tek kullanım: usedAt IS NULL iken işaretlenir.
    if (await consumeRecoveryCode(u.id, recoveryCode)) verified = true
  }

  if (!verified) {
    await codeGuessDailyLimiter.limit(dailyKey)
    throw new TwoFactorInvalidError()
  }

  // Tek-kullanım commit: pending sil. Boş dönerse paralel istek kazanmıştır.
  const [consumed] = await db
    .delete(pendingLogin)
    .where(eq(pendingLogin.id, pending.id))
    .returning({ id: pendingLogin.id })
  if (!consumed) throw new PendingExpiredError()

  // 2FA, Google'ın bu hesaba ilk bağlanışı için istendiyse bağlantı şimdi
  // kurulur (bkz. lib/auth/oauth-link.ts).
  try {
    const linked = await completeLinkTwoFactor(pending.id, u.id)
    // Kalıcı yeni bir giriş yolu eklendi: hesap sahibine bildir (Ayarlar'dan
    // bağlamadaki bildirimin karşılığı).
    if (linked && u.email && isOAuthProviderId(linked.provider)) {
      void sendMail({
        to: u.email,
        ...accountLinkedEmail({
          providerLabel: OAUTH_PROVIDER_LABELS[linked.provider],
        }),
      })
    }
  } catch {
    // Bağlanamasa da giriş tamamlanır; sonraki Google girişinde kod yeniden sorulur.
  }

  return { id: u.id, email: u.email, name: u.name, image: u.image }
}

// ─── Sağlayıcı profilindeki fotoğraf URL'i ───
// users.image HER girişte bununla tazelenir (bkz. jwt callback). Adapter image'ı
// yalnız createUser sırasında yazıyor; Facebook'un platform-lookaside URL'i ise
// imzalı ve SÜRELİ (`ext` parametresi bir bitiş zaman damgası). Bir kez yazılıp
// bırakılırsa kullanıcının avatarı birkaç hafta içinde 404'e düşer ve sessizce
// baş harflere (AvatarFallback) iner. Google'ın lh3 URL'i kalıcı, ama tazelemek
// orada da bayat fotoğrafı düzeltir. customImage'a dokunulmaz: özel avatar
// yükleyen kullanıcının görseli bu alandan bağımsız.
function providerImage(
  provider: string | undefined,
  profile: unknown,
): string | null {
  if (!provider || typeof profile !== "object" || profile === null) return null
  const picture = (profile as { picture?: unknown }).picture

  if (provider === "google") {
    return typeof picture === "string" ? picture : null
  }
  if (provider === "facebook") {
    // Graph: picture.data.url — alanların hiçbiri garanti değil.
    if (typeof picture !== "object" || picture === null) return null
    const url = (picture as { data?: { url?: unknown } }).data?.url
    return typeof url === "string" ? url : null
  }
  return null
}

const baseAdapter = DrizzleAdapter(db, {
  usersTable: users,
  accountsTable: accounts,
  sessionsTable: sessions,
  verificationTokensTable: verificationTokens,
})

// linkAccount yalnız signIn callback'in izin verdiği hedefe ya da bu istekte
// yaratılan kullanıcıya bağlar (bkz. lib/auth/link-guard.ts).
const adapter: Adapter = {
  ...baseAdapter,
  async createUser(data) {
    const created = await baseAdapter.createUser!(data)
    markUserCreated(created.id)
    return created
  },
  async linkAccount(account) {
    await assertLinkAllowed(account, async (userId) => {
      const [row] = await db
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1)
      return row?.email ?? null
    })
    await baseAdapter.linkAccount!(account)
  },
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  adapter,
  session: { strategy: "jwt" },
  // Auth hataları NextAuth'un varsayılan (İngilizce) sayfalarına değil ana
  // sayfaya döner; LoginDialogHost ?error= kodunu Türkçe mesaja çevirip modalı
  // yeniden açar. Bkz. components/auth/login-dialog-host.tsx.
  //
  // İKİSİ de gerekli: @auth/core hatayı sınıfının `kind`'ine göre yönlendiriyor
  // (pageKind = error.kind, pagePath = pages[pageKind]). AccessDenied/Verification
  // "error" kind'ında, ama SignInError türevleri — OAuthAccountNotLinked,
  // OAuthCallbackError, MissingCSRF — "signIn" kind'ında. Yalnız `error`
  // verilseydi en sık karşılaşılan hata olan OAuthAccountNotLinked (aynı
  // e-postayla ikinci bir sağlayıcı denemesi) hâlâ İngilizce /api/auth/signin
  // sayfasına düşerdi.
  pages: { signIn: "/", error: "/" },
  // Sağlayıcılar auth.ts'te komple override edilir (auth.config.ts middleware
  // listesi [Google] aynen kalır; middleware provider çalıştırmaz). Google
  // allowDangerousEmailAccountLinking GÜVENLİDİR çünkü: (a) credentials kullanıcısı
  // e-posta doğrulanmadan asla oluşmaz, (b) Google profilleri yalnız email_verified
  // === true ile kabul edilir (aşağıdaki signIn callback), (c) e-postası
  // kanıtlanmamış (users.emailVerified null; ör. Facebook ile açılmış) satıra
  // bağlama signIn callback'te reddedilir (isUnverifiedLinkTarget). Kalan
  // hedeflerde iki taraf da e-posta
  // sahipliğini kanıtladığından aynı users satırına bağlanma güvenli. TOTP'si açık
  // bir hesaba ilk bağlamada ayrıca 2FA kodu istenir (signIn callback).
  providers: [
    Google({ allowDangerousEmailAccountLinking: true }),
    // Facebook'ta allowDangerousEmailAccountLinking BİLEREK YOK: Google için
    // geçerli olan gerekçe (profil yalnız email_verified === true ile kabul
    // edilir) burada işlemiyor, çünkü Graph /me yanıtında email_verified diye
    // bir alan hiç bulunmuyor — e-posta sahipliği kanıtlanamaz. Aynı e-postaya
    // sahip bir hesap varsa adapter OAuthAccountNotLinked fırlatır ve kullanıcı
    // mevcut yöntemiyle girmeye yönlendirilir.
    Facebook({
      authorization: {
        url: `https://www.facebook.com/${FACEBOOK_GRAPH_VERSION}/dialog/oauth`,
        params: { scope: "email,public_profile" },
      },
      token: `https://graph.facebook.com/${FACEBOOK_GRAPH_VERSION}/oauth/access_token`,
      // Yalnız url override ediliyor: @auth/core provider seçeneklerini DERİN
      // birleştirdiğinden (lib/utils/merge.js) varsayılan `request` (Bearer
      // token'la fetch) olduğu gibi korunur, kopyalamaya gerek yok.
      userinfo: {
        url: `https://graph.facebook.com/${FACEBOOK_GRAPH_VERSION}/me?fields=id,name,email,picture.type(large)`,
      },
      // Yerleşik profile() doğrudan `profile.picture.data.url` okuyor; picture
      // dönmediğinde TypeError ile callback'i patlatır. Alanların hiçbiri
      // garanti değil → hepsi opsiyonel zincirle okunur.
      profile(profile) {
        return {
          id: profile.id,
          name: profile.name ?? null,
          email: profile.email ?? null,
          image: profile.picture?.data?.url ?? null,
        }
      },
    }),
    Credentials({
      credentials: {
        email: {},
        password: {},
        pendingToken: {},
        otp: {},
        recoveryCode: {},
      },
      authorize: async (credentials) => {
        // ── Şekil 2: pendingToken 2FA doğrulaması ──
        const pendingToken =
          typeof credentials?.pendingToken === "string"
            ? credentials.pendingToken
            : ""
        if (pendingToken) {
          return authorizeTwoFactor(
            pendingToken,
            typeof credentials?.otp === "string" ? credentials.otp : "",
            typeof credentials?.recoveryCode === "string"
              ? credentials.recoveryCode
              : "",
          )
        }

        // ── Şekil 1: e-posta + şifre ──
        const email =
          typeof credentials?.email === "string"
            ? normalizeEmail(credentials.email)
            : ""
        const password =
          typeof credentials?.password === "string" ? credentials.password : ""

        // Eksik alan: yine de sabit-süreli yol (dummy hash yak) → timing sızıntısı yok.
        if (!email || !password) {
          await verifyPassword(await dummyHash(), password || "x")
          throw new InvalidCredentialsError()
        }

        const ip = await getClientIp()
        if (
          !(await credentialsLoginLimiter.limit(`email:${email}:ip:${ip}`))
            .success
        ) {
          throw new RateLimitedError()
        }
        const accountKey = `email:${email}`
        const accountOpen =
          (await credentialsAccountLimiter.getRemaining(accountKey)).remaining > 0

        const [user] = await db
          .select({
            id: users.id,
            email: users.email,
            name: users.name,
            image: users.image,
            passwordHash: users.passwordHash,
            totpEnabled: users.totpEnabled,
          })
          .from(users)
          .where(eq(users.email, email))
          .limit(1)

        // Hesabın başarısız deneme tavanı dolmuş: yalnız bu hesaba daha önce
        // giriş yapılmış bir IP'den devam edilebilir. Şifreye bakılmaz ki tavan
        // dolduktan sonra yeni IP'lerden tahmin sürdürülemesin; yanıt kullanıcı
        // olsun olmasın aynı (enumeration yok).
        if (!accountOpen && !(user && (await seenFromIp(user.id, ip)))) {
          await verifyPassword(await dummyHash(), password)
          throw new RateLimitedError()
        }

        // Kullanıcı yok VEYA şifresi yok (sosyal giriş): sabit-süreli dummy verify
        // sonra jenerik hata (enumeration yok, timing yok).
        if (!user || !user.passwordHash) {
          await verifyPassword(await dummyHash(), password)
          await credentialsAccountLimiter.limit(accountKey)
          throw new InvalidCredentialsError()
        }

        const ok = await verifyPassword(user.passwordHash, password)
        if (!ok) {
          await credentialsAccountLimiter.limit(accountKey)
          throw new InvalidCredentialsError()
        }

        // 2FA'lı hesap şifre-only şekille ASLA giremez — /api/auth/callback/credentials'a
        // doğrudan POST edilse bile. loginAction 2FA'yı pending_login ile yürütür.
        if (user.totpEnabled) throw new TwoFactorRequiredError()

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
        }
      },
    }),
    Credentials({
      id: "passkey",
      name: "Geçiş anahtarı",
      credentials: { response: {} },
      authorize: async (credentials) =>
        authorizePasskey(
          typeof credentials?.response === "string" ? credentials.response : "",
        ),
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    // Google hesapları yalnız e-posta doğrulanmışsa kabul edilir (güvenli otomatik
    // bağlamanın önkoşulu). Credentials ve diğer akışlar için engel yok.
    async signIn({ user, account, profile }) {
      if (account?.provider === "google" && profile?.email_verified !== true) {
        return false
      }
      // ─── Oturum açıkken OAuth girişi = hesap bağlama ───
      // Auth.js oturum çerezini kendisi çözer ve bağlı olmayan hesabı o
      // kullanıcıya bağlar; bizim iptal ve sudo kontrollerimizi bilmez. Bağlama
      // yalnız Ayarlar'dan başlatılmış, sudo'lu bir niyetle geçer (bkz.
      // lib/auth/oauth-link.ts authorizeInSessionLink). Çerez geçersizse
      // (iptal edilmiş oturum) silinir ve hiçbir şey bağlanmaz; kullanıcı
      // tekrar denediğinde normal (oturumsuz) girişe düşer.
      if (
        (account?.provider === "google" || account?.provider === "facebook") &&
        (await hasSessionCookie())
      ) {
        const current = await auth()
        if (!current?.user?.id || !current.sid) {
          await clearSessionCookies()
          return "/?hesap-baglama=oturum"
        }
        const decision = await authorizeInSessionLink({
          userId: current.user.id,
          sid: current.sid,
          provider: account.provider,
          providerAccountId: account.providerAccountId,
        })
        if (decision === true) {
          allowLink(account.provider, account.providerAccountId, {
            userId: current.user.id,
          })
        }
        return decision
      }
      if (account?.provider === "google") {
        // TOTP'li mevcut bir hesaba İLK bağlama: Auth.js bağlamadan önce 2FA
        // adımına yönlendir; kod doğrulanınca bağlanır (lib/auth/oauth-link.ts).
        // Token adres çubuğundan LoginDialogHost'ta hemen silinir.
        if (account.type === "oidc" || account.type === "oauth") {
          // E-postası kanıtlanmamış bir hesaba (ör. Facebook ile açılmış)
          // otomatik bağlama yok (bkz. isUnverifiedLinkTarget).
          if (
            await isUnverifiedLinkTarget({
              email: user?.email,
              provider: account.provider,
              providerAccountId: account.providerAccountId,
            })
          ) {
            return withReturnTo("/?error=OAuthAccountNotLinked")
          }
          const pendingToken = await beginLinkTwoFactor({
            email: user?.email,
            provider: account.provider,
            providerAccountId: account.providerAccountId,
            type: account.type,
          })
          if (pendingToken) return withReturnTo(`/?2fa=${encodeURIComponent(pendingToken)}`)
          // Auth.js bu hesabı e-posta eşleşmesiyle mevcut bir satıra
          // bağlayacaksa hedef yalnız bu adresin sahibi olabilir (bkz.
          // lib/auth/link-guard.ts). Yeni kullanıcı yaratılırsa izin
          // kullanılmaz, kendiliğinden düşer.
          if (user?.email) {
            allowLink(account.provider, account.providerAccountId, {
              email: user.email,
            })
          }
        }
        return true
      }
      if (account?.provider === "facebook") {
        // Facebook e-posta döndürmeyebilir: mobilde açılan hesaplarda e-posta
        // hiç olmayabilir, ya da kullanıcı izin ekranından e-postayı kaldırır.
        // Sistemin tamamı e-postaya dayalı (şifre sıfırlama, 2FA, oturum
        // snapshot'ı) → e-postasız kullanıcı yaratmak yerine anlaşılır bir
        // mesajla geri gönder. String dönüş = yönlendirme (@auth/core
        // handleAuthorized: string ise redirect callback'ine geçirilir).
        //
        // Kontrol `profile` değil `user` üzerinden: @auth/core buraya KAYITLI
        // kullanıcıda adapter'ın getUserByAccount ile bulduğu satırı, ilk
        // girişte provider'ın profile() çıktısını geçirir. Böylece e-posta
        // iznini sonradan geri çeken kayıtlı kullanıcı kendi hesabından
        // kilitlenmez — adresi zaten bizde, yeniden almaya ihtiyaç yok.
        if (!user?.email) return withReturnTo("/?error=FacebookNoEmail")
        return true
      }
      return true
    },
    async jwt({ token, user, account, profile }) {
      // ─── İlk giriş ───
      // Kullanıcı kimliğini göm, varsa arşivi iptal et (14 günlük silmeyi
      // durdurur), sağlayıcı fotoğrafını tazele ve bu cihaz için bir oturum
      // kaydı oluşturup id'sini token'a `sid` olarak yaz.
      if (user?.id) {
        token.id = user.id
        const uid = user.id
        // Ayarlar'dan hesap bağlama (bkz. signIn callback): kullanıcı zaten bu
        // cihazda oturumlu. Yeni oturum kaydı açılmaz, mevcut kayıt sürer;
        // profil fotoğrafı da yeni bağlanan sağlayıcınınkiyle ezilmez.
        let linked: Awaited<ReturnType<typeof takeLinkedSession>> = null
        try {
          linked = await takeLinkedSession(uid, account)
        } catch {
          linked = null
        }
        if (linked) {
          token.sid = linked.sid
          token.sidCheckedAt = Date.now()
          // Kalıcı yeni bir giriş yolu eklendi: hesap sahibine bildir
          // (geçiş anahtarı eklemedeki bildirimin karşılığı). Zaten bağlı bir
          // hesapla yeniden doğrulamada bildirim yok.
          const provider = account?.provider
          if (
            linked.newLink &&
            user.email &&
            provider &&
            isOAuthProviderId(provider)
          ) {
            void sendMail({
              to: user.email,
              ...accountLinkedEmail({
                providerLabel: OAUTH_PROVIDER_LABELS[provider],
              }),
            })
          }
          return token
        }
        // Aynı UPDATE'e biner: ek round-trip yok. Fotoğraf okunamazsa alan
        // set'e hiç girmez, mevcut değer korunur.
        const image = providerImage(account?.provider, profile)
        // E-posta kanıtı (bkz. lib/auth/oauth-link.ts isUnverifiedLinkTarget):
        // Google'ın doğruladığı adres bu satırın adresiyle aynıysa satırın
        // e-postası kanıtlanmıştır. Farklı adresli bir Google hesabı (Ayarlar'dan
        // bağlanmış olabilir) satırın adresi için kanıt değildir.
        const proven =
          account?.provider === "google" &&
          profile?.email_verified === true &&
          typeof profile.email === "string" &&
          typeof user.email === "string" &&
          normalizeEmail(profile.email) === normalizeEmail(user.email)
        try {
          await db
            .update(users)
            .set({
              archivedAt: null,
              ...(image ? { image } : {}),
              ...(proven
                ? { emailVerified: sql`COALESCE(${users.emailVerified}, now())` }
                : {}),
            })
            .where(eq(users.id, uid))
        } catch {
          // Arşiv iptali / avatar tazeleme başarısız olsa da girişi engelleme.
        }
        // Oturum kaydı ŞART: iptal (uzaktan çıkış, şifre değişikliği, anahtar
        // silme) bu satır üzerinden zorlanır. Kayıt yazılamazsa giriş
        // başarısız olur; sid'siz bir token hiçbir yoldan iptal edilemezdi.
        // Tipik neden: geçiş anahtarı silinirken aynı anahtarla giriş (FK
        // ihlali) ya da geçici DB hatası — kullanıcı yeniden dener.
        const info = await readRequestDeviceInfo()
        const [row] = await db
          .insert(userSessions)
          .values({
            userId: uid,
            userAgent: info.userAgent,
            deviceLabel: info.deviceLabel,
            ip: info.ip,
            locationLabel: info.locationLabel,
            passkeyId: user.passkeyId ?? null,
          })
          .returning({ id: userSessions.id })
        if (!row) throw new Error("user_session insert returned no row")
        token.sid = row.id
        token.sidCheckedAt = Date.now()
        // Taze giriş = yeni yapılmış bir kimlik doğrulaması: bu oturuma sudo
        // penceresi açılır (bkz. lib/auth/sudo.ts). Giriş sonrası geçiş anahtarı
        // önerisi böylece şifreyi ikinci kez sormadan anahtar oluşturabilir.
        try {
          await grantSudo(uid, row.id)
        } catch {
          // Redis erişilemezse hassas işlemde yeniden doğrulama istenir, o kadar.
        }
        return token
      }

      // ─── Sonraki istekler: revoke zorlaması (throttle'lı) ───
      // Oturum satırı silinmiş veya revokedAt dolmuşsa token'ı geçersiz kıl
      // (null döndür) → kullanıcı çıkış yapmış sayılır. Uzaktan oturum kapatma
      // ve "tüm cihazlardan çıkış" bu kontrolle veri katmanında zorlanır.
      // (token alanları bu v5 beta'sında {} olarak gelir; mevcut `token.id as
      // string` kalıbına uyup cast ediyoruz.)
      const sid = token.sid as string | undefined
      // sid'siz token iptal edilemez → geçersiz say (bkz. ilk giriş dalı).
      if (!sid) return null
      const now = Date.now()
      const last = (token.sidCheckedAt as number | undefined) ?? 0
      if (now - last >= SID_CHECK_INTERVAL_MS) {
        try {
          const [row] = await db
            .select({ revokedAt: userSessions.revokedAt })
            .from(userSessions)
            .where(eq(userSessions.id, sid))
            .limit(1)
          if (!row || row.revokedAt) return null
          await db
            .update(userSessions)
            .set({ lastSeenAt: new Date() })
            .where(eq(userSessions.id, sid))
          token.sidCheckedAt = now
        } catch {
          // DB hatasında oturumu düşürme; bir sonraki turda yeniden denenir.
        }
      }
      return token
    },
    session({ session, token }) {
      if (token?.id && session.user) {
        session.user.id = token.id as string
      }
      if (token?.sid) {
        session.sid = token.sid as string
      }
      return session
    },
  },
})
