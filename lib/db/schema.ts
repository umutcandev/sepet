import {
  pgTable,
  text,
  timestamp,
  integer,
  bigint,
  numeric,
  boolean,
  uuid,
  jsonb,
  primaryKey,
  uniqueIndex,
  index,
  check,
} from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"
import type { AdapterAccountType } from "next-auth/adapters"
import type { ConversationStatus } from "@/lib/assistant/conversation-status"
import type { MatchResult, OptimizationSummary } from "@/lib/ai/schemas"
import type { SharedMessage } from "@/lib/assistant/share-types"
import type { ReportReason } from "@/lib/reports/reasons"
import type {
  RecordShareKind,
  SharedRecordSnapshot,
} from "@/lib/records/record-data"

export type ConversationSource = "web" | "mcp"
export type ReceiptSource = "web_ocr" | "mcp_client"

export const users = pgTable("user", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name"),
  email: text("email").unique(),
  emailVerified: timestamp("emailVerified", { mode: "date" }),
  // Sosyal sağlayıcı (Google/Facebook) fotoğrafı. customImage doluysa
  // görüntülenen avatar onu ezer; "Kaldır" customImage'i null'lar.
  image: text("image"),
  customImage: text("customImage"),
  onboardingCompletedAt: timestamp("onboardingCompletedAt", { mode: "date" }),
  // Konum tercihi: lat/lng dolu = konum mevcut; selectedDepotIds Kiler şube ID'leri.
  locationLat: numeric("locationLat", { precision: 9, scale: 6 }),
  locationLng: numeric("locationLng", { precision: 9, scale: 6 }),
  locationDistance: integer("locationDistance"),
  locationLabel: text("locationLabel"),
  selectedDepotIds: jsonb("selectedDepotIds").$type<string[]>(),
  locationUpdatedAt: timestamp("locationUpdatedAt", { mode: "date" }),
  // ─── Kullanım katmanı (plan) ───
  // Aylık kotalar plan'a göre belirlenir (bkz. lib/usage/limits.ts). Mevcut
  // kullanıcılar 'free' default'u ile başlar; Pro'ya yükseltme Polar abonelik
  // webhook'larıyla set edilir (bkz. app/api/webhooks/polar).
  plan: text("plan").$type<"free" | "pro">().notNull().default("free"),
  // ─── Polar abonelik senkronizasyonu ───
  // `plan` tek doğruluk kaynağıdır; aşağıdaki alanlar Polar webhook'larıyla
  // senkronlanır ve yalnızca Abonelik panelini beslemek (durum, yenilenme tarihi)
  // ve müşteri portalını açmak içindir. Checkout sırasında externalCustomerId =
  // users.id geçilir, böylece Polar müşterisi bu hesaba bağlanır; polarCustomerId
  // ilk webhook'la yazılır. Yıllık/aylık ayrımı productId eşlemesinden gelir.
  polarCustomerId: text("polarCustomerId"),
  polarSubscriptionId: text("polarSubscriptionId"),
  subscriptionStatus: text("subscriptionStatus"),
  subscriptionInterval: text("subscriptionInterval").$type<"month" | "year">(),
  // Dönem başı (= yenileme günü). Kullanım kotası takvim ayına değil, bu günün
  // gün-of-month'una sabitli aylık pencereye göre sıfırlanır (bkz.
  // lib/usage/period.ts billingPeriod). Aylık/yıllık fark etmez: anchorDay
  // yenilemeler boyunca sabit kaldığından kota her zaman aylık sıfırlanır.
  subscriptionCurrentPeriodStart: timestamp("subscriptionCurrentPeriodStart", {
    mode: "date",
  }),
  subscriptionCurrentPeriodEnd: timestamp("subscriptionCurrentPeriodEnd", {
    mode: "date",
  }),
  subscriptionCancelAtPeriodEnd: boolean("subscriptionCancelAtPeriodEnd")
    .notNull()
    .default(false),
  // Son uygulanan abonelik event'inin Polar `modifiedAt`'i. Polar event
  // sırasını garanti etmez; aynı aboneliğin daha eski bir anlık görüntüsü
  // (gecikmiş/yeniden denenen teslimat) bundan eskiyse atlanır (bkz.
  // app/api/webhooks/polar).
  subscriptionModifiedAt: timestamp("subscriptionModifiedAt", { mode: "date" }),
  // ─── Hesap arşivleme (yumuşak silme) ───
  // "Hesabımı sil" verileri anında silmez; archivedAt'i set eder ve oturumları
  // kapatır. 14 gün içinde tekrar giriş yapılmazsa cron (purge-archived) satırı
  // kalıcı siler (cascade ile tüm bağlı veriler). Re-login archivedAt'i null'lar.
  archivedAt: timestamp("archivedAt", { mode: "date" }),
  // ─── E-posta/şifre kimlik doğrulama ───
  // Yalnız sosyal girişle açılan hesaplarda passwordHash null'dır — "şifresi var" testi
  // passwordHash IS NOT NULL'dır (credentials için `accounts` satırı gerekmez).
  // passwordHash argon2id; passwordUpdatedAt sıfırlama/değiştirmede güncellenir.
  // TOTP 2FA: totpEnabled açıkken totpSecretEnc (AES-256-GCM) dolu; totpLastUsedStep
  // en son kabul edilen TOTP adımıdır (aynı kodun tekrar oynatılmasını engeller).
  passwordHash: text("passwordHash"),
  passwordUpdatedAt: timestamp("passwordUpdatedAt", { mode: "date" }),
  totpEnabled: boolean("totpEnabled").notNull().default(false),
  totpSecretEnc: text("totpSecretEnc"),
  totpLastUsedStep: integer("totpLastUsedStep"),
  // ─── Geçiş anahtarı (WebAuthn) kullanıcı tanıtıcısı ───
  // Authenticator'a `user.id` olarak verilen opak, rastgele 32 bayt (base64url).
  // Spec gereği PII olamaz (e-posta/user id değil); ilk geçiş anahtarında bir kez
  // üretilir ve kullanıcının tüm anahtarlarında aynı kalır — aynı cihazda ikinci
  // kayıt eskisinin üzerine yazılır, girişte userHandle bu değerle eşleşmeli.
  webauthnUserId: text("webauthnUserId").unique(),
})

export const accounts = pgTable(
  "account",
  {
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").$type<AdapterAccountType>().notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("providerAccountId").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (account) => [
    primaryKey({ columns: [account.provider, account.providerAccountId] }),
  ],
)

export const sessions = pgTable("session", {
  sessionToken: text("sessionToken").primaryKey(),
  userId: text("userId")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { mode: "date" }).notNull(),
})

// ─── Cihaz oturumları (Ayarlar → Hesap → Aktif oturumlar) ───
// NextAuth JWT stratejisi kullandığı için yukarıdaki `session` tablosu boştur.
// Çok-cihaz listeleme, uzaktan oturum kapatma ve "tüm cihazlardan çıkış" için
// kendi oturum kayıtlarımızı burada tutarız. Her satırın `id`'si JWT'ye `sid`
// olarak gömülür; jwt callback bunu doğrular (revokedAt dolu → oturum düşer).
export const userSessions = pgTable(
  "user_session",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    userAgent: text("userAgent"),
    deviceLabel: text("deviceLabel"),
    ip: text("ip"),
    locationLabel: text("locationLabel"),
    createdAt: timestamp("createdAt", { mode: "date" }).notNull().defaultNow(),
    lastSeenAt: timestamp("lastSeenAt", { mode: "date" })
      .notNull()
      .defaultNow(),
    revokedAt: timestamp("revokedAt", { mode: "date" }),
    // Oturum bir geçiş anahtarıyla açıldıysa o anahtar; diğer yöntemlerde null.
    // Anahtar silinince bu oturum satırları da SİLİNİR → jwt callback satırı
    // bulamayıp token'ı geçersiz kılar (bkz. deletePasskeyAction). CASCADE
    // bilinçli: "set null" iken iptal (UPDATE) ile silme (DELETE) iki ayrı
    // ifadeydi; arada aynı anahtarla açılan oturumun passkeyId'si null'a düşüp
    // iptalden kaçıyordu. FK kilidi sayesinde eşzamanlı bir oturum kaydı ya
    // silmeden önce yazılıp onunla birlikte silinir ya da FK hatasıyla düşer
    // (o durumda giriş de başarısız olur, bkz. auth.ts jwt callback).
    passkeyId: text("passkeyId").references(() => passkeys.id, {
      onDelete: "cascade",
    }),
  },
  (t) => [index("user_session_user_idx").on(t.userId)],
)

export const verificationTokens = pgTable(
  "verificationToken",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { mode: "date" }).notNull(),
  },
  (vt) => [primaryKey({ columns: [vt.identifier, vt.token] })],
)

// ─── E-posta doğrulama (kayıt + 2FA kurulum yeniden doğrulaması) ───
// Credentials kaydında kullanıcı satırı e-posta DOĞRULANMADAN OLUŞTURULMAZ.
// Kayıtta hesaplanan argon2id hash'i, doğrulama tamamlanana dek burada
// `payload`ta bekler; böylece kurbanın posta kutusuna erişmeden credentials
// yoluyla bir `users` satırı yaratılamaz. Google için de aynısı geçerli
// (email_verified zorunlu) → allowDangerousEmailAccountLinking güvenli.
//
// TEK İSTİSNA Facebook: Graph /me e-posta doğrulama bilgisi vermiyor, dolayısıyla
// bir Facebook satırının e-postası kanıtlanmış SAYILMAZ. Kanıt `user.emailVerified`
// alanında kalıcı tutulur (Facebook ile açılan satırda null kalır). Bu yüzden (a)
// Facebook'ta otomatik hesap bağlama kapalı, (b) Google kanıtsız satıra kendiliğinden
// bağlanmaz (lib/auth/oauth-link.ts → isUnverifiedLinkTarget), (c) kanıtsız şifresiz
// bir satır credentials kaydını ememez (lib/actions/credentials-auth.ts →
// completeSignup). Birlikte ön-kayıt / hesap devralma senaryosunu kapatırlar.
//
// purpose "totp_setup" (şifresiz hesapta 2FA kurulumu için yeniden
// doğrulama) ve "reauth" (şifresiz hesapta hassas işlem öncesi yeniden
// doğrulama, bkz. lib/auth/sudo.ts) için userId dolu. Sosyal giriş hesabına
// şifre belirleme burada DEĞİL, password_reset üzerinden link ile yürür (bkz.
// requestSetPasswordLinkAction).
// Kod ve token yalnız HMAC (codeHash/tokenHash) olarak saklanır. Tek satır per
// (email, purpose): yeni istek öncekini ezer. TTL 15 dk, max 5 deneme.
export const emailVerification = pgTable(
  "email_verification",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    email: text("email").notNull(),
    purpose: text("purpose")
      .$type<"signup" | "totp_setup" | "reauth">()
      .notNull(),
    userId: text("userId").references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("codeHash").notNull(),
    tokenHash: text("tokenHash").notNull(),
    payload: jsonb("payload").$type<{ passwordHash?: string }>(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expiresAt", { mode: "date" }).notNull(),
    createdAt: timestamp("createdAt", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("email_verification_email_purpose_idx").on(t.email, t.purpose),
    uniqueIndex("email_verification_token_idx").on(t.tokenHash),
  ],
)

// ─── Şifre sıfırlama ───
// Yalnız `passwordHash` dolu (şifresi olan) kullanıcılar için üretilir. Kod +
// link (token) HMAC olarak saklanır. TTL 15 dk, max 5 deneme; başarılı sıfırlama
// kullanıcının tüm `user_session` satırlarını revoke eder (tüm cihazlar düşer).
export const passwordReset = pgTable(
  "password_reset",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("codeHash").notNull(),
    tokenHash: text("tokenHash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expiresAt", { mode: "date" }).notNull(),
    createdAt: timestamp("createdAt", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("password_reset_token_idx").on(t.tokenHash),
    index("password_reset_user_idx").on(t.userId),
  ],
)

// ─── 2FA ön-doğrulama ara durumu ───
// Şifre doğrulandıktan sonra, TOTP kodu girilmeden önceki geçici durum. Ham token
// yalnız istemci state'inde; DB'de sadece HMAC. TTL 5 dk, max 5 deneme. Tek
// kullanım: başarılı doğrulamada `DELETE ... RETURNING` ile tüketilir. Yarı-
// doğrulanmış oturum cookie'si YOKTUR — 2FA tamamlanana dek hiçbir session yazılmaz.
export const pendingLogin = pgTable(
  "pending_login",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("tokenHash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expiresAt", { mode: "date" }).notNull(),
    createdAt: timestamp("createdAt", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("pending_login_token_idx").on(t.tokenHash)],
)

// ─── 2FA kurtarma kodları ───
// 2FA açılışında üretilen tek kullanımlık kodlar (yalnız HMAC saklanır; düz metin
// kullanıcıya BİR KEZ gösterilir). Tüketim atomik: `UPDATE ... SET usedAt = now()
// WHERE id = ? AND usedAt IS NULL RETURNING`. 2FA kapatılınca tüm satırlar silinir.
export const twoFactorRecoveryCode = pgTable(
  "two_factor_recovery_code",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("codeHash").notNull(),
    usedAt: timestamp("usedAt", { mode: "date" }),
    createdAt: timestamp("createdAt", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("two_factor_recovery_user_idx").on(t.userId)],
)

// ─── Geçiş anahtarları (WebAuthn / passkey) ───
// Her satır bir kimlik bilgisi. Sır yok: publicKey yalnız imza doğrular, özel
// anahtar authenticator'dan hiç çıkmaz. credentialId global unique — aynı
// kimlik ikinci kez kaydedilemez (L3: RP kaydı reddetmeli).
//
// counter WebAuthn'da uint32 → int4'e sığmaz, bigint. Senkronize anahtarlarda
// (iCloud, Google…) hep 0 kalır; sıfırdan farklıysa gerilemesi klon işaretidir
// ve doğrulama reddedilir (bkz. lib/auth/webauthn.ts).
// deviceType kayıtta sabittir (singleDevice = cihaza bağlı, multiDevice =
// senkronize edilebilir); backedUp ise her girişte tazelenir, sonradan değişebilir.
export const passkeys = pgTable(
  "passkey",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    credentialId: text("credentialId").notNull(),
    publicKey: text("publicKey").notNull(),
    counter: bigint("counter", { mode: "number" }).notNull().default(0),
    transports: jsonb("transports").$type<string[]>(),
    aaguid: text("aaguid"),
    deviceType: text("deviceType")
      .$type<"singleDevice" | "multiDevice">()
      .notNull(),
    backedUp: boolean("backedUp").notNull().default(false),
    name: text("name").notNull(),
    createdAt: timestamp("createdAt", { mode: "date" }).notNull().defaultNow(),
    lastUsedAt: timestamp("lastUsedAt", { mode: "date" }),
  },
  (t) => [
    uniqueIndex("passkey_credential_idx").on(t.credentialId),
    index("passkey_user_idx").on(t.userId),
  ],
)

// ─── Sepet: ürün / fiyat cache ───

export const products = pgTable(
  "product",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    productId: text("productId").notNull(),
    name: text("name").notNull(),
    brand: text("brand"),
    category: text("category"),
    imageUrl: text("imageUrl"),
    averagePrice: numeric("averagePrice", { precision: 10, scale: 2 }),
    lastFetchedAt: timestamp("lastFetchedAt", { mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("product_productid_idx").on(t.productId)],
)

// Kullanılmıyor: barkod eşlemesi Kiler'de.
export const barcodeMap = pgTable("barcode_map", {
  barcode: text("barcode").primaryKey(),
  productId: text("productId").notNull(),
  resolvedAt: timestamp("resolvedAt", { mode: "date" }).notNull().defaultNow(),
})

export const priceSnapshots = pgTable(
  "price_snapshot",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    productId: uuid("productId")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    marketName: text("marketName").notNull(),
    price: numeric("price", { precision: 10, scale: 2 }).notNull(),
    inStock: boolean("inStock").notNull().default(true),
    marketUrl: text("marketUrl"),
    priceModifiedAt: timestamp("priceModifiedAt", { mode: "date" }),
    capturedAt: timestamp("capturedAt", { mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("price_snapshot_product_captured_idx").on(
      t.productId,
      t.capturedAt.desc(),
    ),
    index("price_snapshot_market_product_idx").on(t.marketName, t.productId),
  ],
)

// ─── Fiş OCR: receipts + items ───

export const receipts = pgTable(
  "receipt",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Kaydın geldiği sohbet + tool-call. `basket` ile aynı dedup mekanizması:
    // sohbet yeniden yüklendiğinde "Kaydedildi" durumu sunucudan kurulabilsin ve
    // aynı karttan ikinci bir satır oluşmasın (bkz. basket_conv_tool_idx).
    // Sohbet silinirse fiş korunur → set null.
    conversationId: uuid("conversationId").references(() => conversations.id, {
      onDelete: "set null",
    }),
    sourceToolCallId: text("sourceToolCallId"),
    // Kullanıcının verdiği ad. Sepette baştan vardı, fişte yoktu — bu yüzden
    // her fiş listede birbirinin aynı görünüyordu. Boş bırakılırsa kayıt anında
    // otomatik ad üretilir (bkz. autoReceiptName).
    name: text("name"),
    marketName: text("marketName"),
    purchaseDate: timestamp("purchaseDate", { mode: "date" }),
    totalAmount: numeric("totalAmount", { precision: 10, scale: 2 }),
    // Üçü de MCP fişinde (source = mcp_client) null: görseli istemci model okur.
    imageUrl: text("imageUrl"),
    imageR2Key: text("imageR2Key"),
    // Fişin hangi modelle okunduğu. Varsayılan yok; yazan taraf: OCR_MODEL_NAME.
    ocrModel: text("ocrModel"),
    source: text("source")
      .$type<ReceiptSource>()
      .notNull()
      .default("web_ocr"),
    bestSingleMarket: text("bestSingleMarket"),
    bestSingleTotal: numeric("bestSingleTotal", { precision: 10, scale: 2 }),
    potentialSavingsTL: numeric("potentialSavingsTL", {
      precision: 10,
      scale: 2,
    }),
    // `$type` olmadan bu kolon `unknown` dönüyor ve okuma tarafında körlemesine
    // cast ediliyordu. Tip artık taşınıyor; yine de okuyan taraf zod ile
    // doğrular (eski kayıtlar eksik alan içerebilir — bkz. lib/basket-plan.ts).
    summaryJson: jsonb("summaryJson").$type<OptimizationSummary>(),
    createdAt: timestamp("createdAt", { mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("receipt_user_created_idx").on(t.userId, t.createdAt.desc()),
    uniqueIndex("receipt_conv_tool_idx").on(
      t.userId,
      t.conversationId,
      t.sourceToolCallId,
    ),
  ],
)

export const receiptItems = pgTable(
  "receipt_item",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    receiptId: uuid("receiptId")
      .notNull()
      .references(() => receipts.id, { onDelete: "cascade" }),
    // Kalemlerin fişteki sırası. Sırasız SELECT PostgreSQL'de sıra garantisi
    // vermez (satır güncellemesi/VACUUM sonrası dizilim değişebilir); önceki
    // doğru görünüm tesadüftü. Okuma tarafı orderBy(asc(sortIndex)) kullanır.
    sortIndex: integer("sortIndex").notNull().default(0),
    rawName: text("rawName").notNull(),
    searchQuery: text("searchQuery"),
    quantity: numeric("quantity", { precision: 10, scale: 3 })
      .notNull()
      .default("1"),
    unit: text("unit").notNull().default("adet"),
    receiptUnitPrice: numeric("receiptUnitPrice", {
      precision: 10,
      scale: 2,
    }),
    receiptTotalPrice: numeric("receiptTotalPrice", {
      precision: 10,
      scale: 2,
    }),
    matchedProductId: text("matchedProductId"),
    matchedName: text("matchedName"),
    matchedBrand: text("matchedBrand"),
    matchedImageUrl: text("matchedImageUrl"),
    bestMarket: text("bestMarket"),
    bestPrice: numeric("bestPrice", { precision: 10, scale: 2 }),
    savingsTL: numeric("savingsTL", { precision: 10, scale: 2 }),
    lookupStatus: text("lookupStatus").$type<MatchResult["lookupStatus"]>(),
  },
  (t) => [index("receipt_item_receipt_idx").on(t.receiptId)],
)

// ─── Sepetlerim: doğal dil ile oluşturulup kaydedilen sepetler ───

export const baskets = pgTable(
  "basket",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    conversationId: uuid("conversationId").references(() => conversations.id, {
      onDelete: "set null",
    }),
    sourceToolCallId: text("sourceToolCallId"),
    name: text("name").notNull(),
    bestSingleMarket: text("bestSingleMarket"),
    bestSingleTotal: numeric("bestSingleTotal", { precision: 10, scale: 2 }),
    twoMarketSavingsTL: numeric("twoMarketSavingsTL", {
      precision: 10,
      scale: 2,
    }),
    // Sepetin GERÇEK içeriği burada: her iki planın (tek market / iki market)
    // kalem bazında dökümü. Kalem satırları planın fiyatını taşımaz, bu jsonb
    // taşır — bkz. lib/basket-plan.ts ve basket_item.minPrice yorumu.
    summaryJson: jsonb("summaryJson").$type<OptimizationSummary>(),
    createdAt: timestamp("createdAt", { mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("basket_user_created_idx").on(t.userId, t.createdAt.desc()),
    uniqueIndex("basket_conv_tool_idx").on(
      t.userId,
      t.conversationId,
      t.sourceToolCallId,
    ),
  ],
)

export const basketItems = pgTable(
  "basket_item",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    basketId: uuid("basketId")
      .notNull()
      .references(() => baskets.id, { onDelete: "cascade" }),
    // Kullanıcının yazdığı liste sırası. Bkz. receipt_item.sortIndex.
    sortIndex: integer("sortIndex").notNull().default(0),
    rawName: text("rawName").notNull(),
    searchQuery: text("searchQuery").notNull(),
    quantity: numeric("quantity", { precision: 10, scale: 3 })
      .notNull()
      .default("1"),
    unit: text("unit").notNull().default("adet"),
    matchedProductId: text("matchedProductId"),
    matchedName: text("matchedName"),
    matchedBrand: text("matchedBrand"),
    matchedImageUrl: text("matchedImageUrl"),
    // Eşleşme sonucu. Kaydedilmediği için kayıt sayfası "eşleşme yok" ile "veri
    // yok"u aynı tireye indiriyordu; artık ayrı gösterilebiliyor.
    lookupStatus: text("lookupStatus").$type<MatchResult["lookupStatus"]>(),
    // DİKKAT — bu bir PLAN fiyatı DEĞİL. Temsilci ürünün tüm marketlerdeki en
    // düşük fiyatı ve onu veren zincir; yalnızca referans/arama içindir. Eskiden
    // `bestPrice`/`bestMarket` adıyla duruyor ve kayıt sayfasında sepet toplamı
    // gibi gösteriliyordu: her kalemi ayrı bir marketten toplayan, kullanıcıya
    // hiç önerilmemiş üçüncü bir sepet. Gösterilecek fiyat daima
    // `basket.summaryJson` içindeki seçili planın allocation'ından okunur.
    minPrice: numeric("minPrice", { precision: 10, scale: 2 }),
    minPriceMarket: text("minPriceMarket"),
  },
  (t) => [index("basket_item_basket_idx").on(t.basketId)],
)

// ─── Asistan: sohbet geçmişi ───

export const conversations = pgTable(
  "conversation",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    // Sidebar ikonunu süren kalıcı durum: "awaiting" (onay bekliyor) |
    // "completed" (karşılaştırma/optimizasyon tamamlandı). Bkz.
    // lib/assistant/conversation-status.ts. Varsayılan "awaiting" — yarıda
    // kalan/eski sohbetler bugünkü draft ikonuyla aynı görünür.
    status: text("status")
      .$type<ConversationStatus>()
      .notNull()
      .default("awaiting"),
    // Kullanıcının sabitlediği sohbet. Sidebar'da "Yıldızlı" grubunda üstte
    // gösterilir; updatedAt'i etkilemez (yıldızlamak sohbeti zıplatmaz).
    starred: boolean("starred").notNull().default(false),
    // MCP istemcisinden gelen sohbetler, istemci adıyla rozetlenir.
    source: text("source").$type<ConversationSource>().notNull().default("web"),
    clientName: text("clientName"),
    // Sürmekte olan turun sürdürülebilir akışı (bkz. lib/assistant/resumable.ts).
    activeStreamId: text("activeStreamId"),
    activeStreamAt: timestamp("activeStreamAt", { mode: "date" }),
    createdAt: timestamp("createdAt", { mode: "date" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("conv_user_updated_idx").on(t.userId, t.updatedAt.desc())],
)

export const conversationMessages = pgTable(
  "conversation_message",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversationId")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    parts: jsonb("parts").notNull(),
    metadata: jsonb("metadata"),
    sequence: integer("sequence").notNull(),
    createdAt: timestamp("createdAt", { mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("msg_conv_seq_idx").on(t.conversationId, t.sequence)],
)

// Kullanıcının bildirdiği asistan yanıtları. Metin kopyadır: sohbet silinse de incelenebilsin.
// 90 gün sonra cron siler; hesap silinince cascade ile gider.
export const contentReports = pgTable(
  "content_report",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    messageId: uuid("messageId").references(() => conversationMessages.id, {
      onDelete: "set null",
    }),
    source: text("source").$type<"web" | "android">().notNull(),
    reason: text("reason").$type<ReportReason>().notNull(),
    note: text("note"),
    prompt: text("prompt"),
    answer: text("answer").notNull(),
    status: text("status")
      .$type<"open" | "resolved">()
      .notNull()
      .default("open"),
    createdAt: timestamp("createdAt", { mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("content_report_message_idx").on(t.messageId),
    index("content_report_user_idx").on(t.userId),
    index("content_report_created_idx").on(t.createdAt),
  ],
)

// ─── Paylaşılan sohbetler (anlık görüntü) ───
//
// "Bağlantıya sahip herkes" paylaşımı. Sohbetin canlı mesajları DEĞİL,
// paylaşım anında alınmış TEMİZLENMİŞ bir kopyası saklanır (bkz.
// lib/assistant/share-snapshot.ts): fiş görselleri, R2 anahtarları, yakın
// şube adları ve istemciden gelen ham metadata kopyaya girmez. Sonradan
// yazılan mesajlar kullanıcı "Güncelle" demedikçe görünmez.
//
// Sohbet başına tek satır. Paylaşımı kapatmak satırı SİLER: aynı sohbet tekrar
// paylaşılırsa yeni bir token üretilir, eski bağlantı bir daha açılmaz. Sohbet
// ya da hesap silinince cascade ile gider; arşivlenmiş (silinmeyi bekleyen)
// hesabın paylaşımları okuma tarafında gizlenir.
//
// token 128 bit rastgele (base64url, 22 karakter); URL'deki tek anahtar odur.
// Düz saklanır: sahibi bağlantıyı tekrar kopyalayabilmeli, ve DB'yi okuyabilen
// biri zaten sohbetlerin kendisini okuyabilir — hash bir şey kazandırmaz.
export const conversationShares = pgTable(
  "conversation_share",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    token: text("token").notNull(),
    conversationId: uuid("conversationId")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    messages: jsonb("messages").$type<SharedMessage[]>().notNull(),
    // Kopyanın içerik özeti (başlık + mesajlar). Sohbetin şimdiki hâliyle
    // karşılaştırılır: farklıysa paylaşım penceresi "Güncelle" önerir. Yerinde
    // düzenlenen mesajları (Sepet Özeti'nden ürün değiştirme) da yakalar.
    contentHash: text("contentHash").notNull(),
    // Açıkken paylaşılan sayfada ad gösterilmez. Ad kopyalanmaz, okurken
    // kullanıcı satırından gelir: adını değiştiren ya da anonime geçen
    // kullanıcının tüm paylaşımları anında güncellenir.
    anonymous: boolean("anonymous").notNull().default(false),
    // Sohbetin yüklenen görsellerinin R2 anahtarları, kopyadaki sıra
    // numarasıyla (`data-shared-image` part'ı yalnız numarayı taşır). Yalnız
    // sunucuda okunur: anahtar kullanıcı kimliğini içerir, sayfaya hiç gitmez.
    // Görsel /paylasim/[token]/gorsel/[n] üzerinden, meta verisi silinerek
    // verilir.
    images: jsonb("images").$type<string[]>().notNull().default([]),
    // Açıkken görseller paylaşılan sayfada gösterilmez ("görsel paylaşılmadı").
    // Varsayılan açık: bu alan eklenmeden önceki paylaşımlarda görsel hiç
    // yoktu, öyle kalırlar.
    hideImages: boolean("hideImages").notNull().default(true),
    createdAt: timestamp("createdAt", { mode: "date" })
      .notNull()
      .defaultNow(),
    // Kopyanın alındığı an (ilk paylaşım ya da son "Güncelle").
    updatedAt: timestamp("updatedAt", { mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("conversation_share_token_idx").on(t.token),
    uniqueIndex("conversation_share_conversation_idx").on(t.conversationId),
    index("conversation_share_user_idx").on(t.userId, t.updatedAt.desc()),
  ],
)

// ─── Paylaşılan sepet ve fişler (anlık görüntü) ───
// conversation_share ile aynı kurallar. `imageKey` (fiş görseli) yalnız sunucuda.
export const recordShares = pgTable(
  "record_share",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    token: text("token").notNull(),
    kind: text("kind").$type<RecordShareKind>().notNull(),
    basketId: uuid("basketId").references(() => baskets.id, {
      onDelete: "cascade",
    }),
    receiptId: uuid("receiptId").references(() => receipts.id, {
      onDelete: "cascade",
    }),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    snapshot: jsonb("snapshot").$type<SharedRecordSnapshot>().notNull(),
    contentHash: text("contentHash").notNull(),
    anonymous: boolean("anonymous").notNull().default(false),
    imageKey: text("imageKey"),
    hideImages: boolean("hideImages").notNull().default(true),
    createdAt: timestamp("createdAt", { mode: "date" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("record_share_token_idx").on(t.token),
    uniqueIndex("record_share_basket_idx").on(t.basketId),
    uniqueIndex("record_share_receipt_idx").on(t.receiptId),
    index("record_share_user_idx").on(t.userId, t.updatedAt.desc()),
    check(
      "record_share_target_check",
      sql`(${t.kind} = 'basket' AND ${t.basketId} IS NOT NULL AND ${t.receiptId} IS NULL) OR (${t.kind} = 'receipt' AND ${t.receiptId} IS NOT NULL AND ${t.basketId} IS NULL)`,
    ),
  ],
)

// ─── Kullanım sayaçları: hesap + ay bazında aylık kotalar ───
// Ürün Ara son aramaları: hesaba bağlı, kullanıcı başına en yeni 8 satır tutulur
// (bkz. lib/recent-searches.ts). `queryKey` küçük harfli anahtar: "Süt" ile "süt" tek satır.
export const recentSearches = pgTable(
  "recent_search",
  {
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    queryKey: text("queryKey").notNull(),
    query: text("query").notNull(),
    searchedAt: timestamp("searchedAt", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.queryKey] }),
    index("recent_search_user_time_idx").on(t.userId, t.searchedAt),
  ],
)

//
// Periyot anahtarı "YYYY-MM" olduğu için yeni ay geldiğinde upsert yeni satıra
// (0'dan) yazar — cron'a gerek yoktan lazy reset. Kota kontrolü + artırma tek
// bir atomik INSERT … ON CONFLICT … WHERE ifadesiyle yapılır (bkz.
// lib/usage/usage.ts reserveQuota) → eşzamanlı isteklerde overshoot imkânsız.
// Depolama metrikleri (sepet/fiş) burada tutulmaz; mevcut tablolardan COUNT(*)
// ile okunur.
export const usageCounters = pgTable(
  "usage_counter",
  {
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    period: text("period").notNull(), // "YYYY-MM", ör. "2026-06"
    textMessages: integer("textMessages").notNull().default(0),
    imageAnalyses: integer("imageAnalyses").notNull().default(0),
    mcpLookups: integer("mcpLookups").notNull().default(0),
    updatedAt: timestamp("updatedAt", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.period] })],
)

// ─── MCP: OAuth yetkilendirme sunucusu (bkz. lib/oauth) ───

// first_party: Sepet'in kendi uygulamaları (rıza ekranı yok, "Bağlı uygulamalar"da görünmez).
export type OAuthClientKind = "known" | "cimd" | "dcr" | "first_party"

// DCR ile kaydolan ve rıza ekranında görülen istemciler. CIMD belgeleri
// Redis'te önbelleklenir; buraya yalnız ad/logo için ilk onayda yazılır.
export const oauthClients = pgTable(
  "oauth_client",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    clientId: text("clientId").notNull(),
    kind: text("kind").$type<OAuthClientKind>().notNull(),
    name: text("name").notNull(),
    logoUri: text("logoUri"),
    redirectUris: jsonb("redirectUris").$type<string[]>().notNull(),
    // DCR istemci sırrının HMAC'i (token_endpoint_auth_method=client_secret_post).
    secretHash: text("secretHash"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("createdAt", { mode: "date" }).notNull().defaultNow(),
    lastUsedAt: timestamp("lastUsedAt", { mode: "date" }),
  },
  (t) => [uniqueIndex("oauth_client_client_id_idx").on(t.clientId)],
)

// Kullanıcının bir istemciye verdiği izin. Aynı istemci yeniden bağlanırsa satır güncellenir.
export const oauthGrants = pgTable(
  "oauth_grant",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    clientId: text("clientId").notNull(),
    clientName: text("clientName").notNull(),
    scopes: jsonb("scopes").$type<string[]>().notNull(),
    resource: text("resource").notNull(),
    createdAt: timestamp("createdAt", { mode: "date" }).notNull().defaultNow(),
    lastUsedAt: timestamp("lastUsedAt", { mode: "date" }),
    revokedAt: timestamp("revokedAt", { mode: "date" }),
    revokedReason: text("revokedReason"),
    // Birinci taraf uygulama girişi: cihaz oturumu. Oturum silinince izin ve token'ları da gider.
    sessionId: text("sessionId").references(() => userSessions.id, { onDelete: "cascade" }),
  },
  (t) => [
    index("oauth_grant_user_idx").on(t.userId, t.createdAt.desc()),
    index("oauth_grant_user_client_idx").on(t.userId, t.clientId),
    index("oauth_grant_session_idx").on(t.sessionId),
  ],
)

// Opak token'ların HMAC'i; düz değer hiç saklanmaz.
export const oauthTokens = pgTable(
  "oauth_token",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    grantId: uuid("grantId")
      .notNull()
      .references(() => oauthGrants.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"access" | "refresh">().notNull(),
    tokenHash: text("tokenHash").notNull(),
    // Yenileme zinciri: yeniden kullanılan eski bir refresh token tüm aileyi düşürür.
    familyId: uuid("familyId").notNull(),
    expiresAt: timestamp("expiresAt", { mode: "date" }).notNull(),
    usedAt: timestamp("usedAt", { mode: "date" }),
    createdAt: timestamp("createdAt", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("oauth_token_hash_idx").on(t.tokenHash),
    index("oauth_token_grant_idx").on(t.grantId),
    index("oauth_token_family_idx").on(t.familyId),
    index("oauth_token_expires_idx").on(t.expiresAt),
  ],
)

// MCP çağrı metrikleri. Kullanıcı içeriği tutulmaz; 90 gün saklanır.
export const mcpCallLogs = pgTable(
  "mcp_call_log",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    grantId: uuid("grantId"),
    clientName: text("clientName"),
    tool: text("tool").notNull(),
    status: text("status").$type<"ok" | "error">().notNull(),
    errorCode: text("errorCode"),
    costUnits: integer("costUnits").notNull().default(0),
    durationMs: integer("durationMs").notNull(),
    createdAt: timestamp("createdAt", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [
    index("mcp_call_log_user_idx").on(t.userId, t.createdAt.desc()),
    index("mcp_call_log_created_idx").on(t.createdAt),
  ],
)
