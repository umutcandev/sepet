// Dizin incelemesi için test hesabı: e-postası doğrulanmış, Polar'sız Pro.
// Hesap önce web'den e-posta + şifreyle açılmalı (2FA kapalı).
// Çalıştırma: tsx --env-file=.env.local --import ./scripts/server-only-stub.mjs scripts/mcp-review-account.ts ornek@alan.com
import { eq, sql } from "drizzle-orm"

const { db, users } = await import("../lib/db")

const email = process.argv[2]?.trim().toLowerCase()
if (!email) {
  console.error("Kullanım: scripts/mcp-review-account.ts <e-posta>")
  process.exit(1)
}

const [user] = await db
  .select({ id: users.id, polar: users.polarCustomerId, totp: users.totpEnabled })
  .from(users)
  .where(eq(users.email, email))
  .limit(1)
if (!user) {
  console.error("Hesap bulunamadı; önce web'den kayıt ol.")
  process.exit(1)
}
if (user.polar) {
  console.error("Bu hesabın Polar müşterisi var; webhook planı ezebilir. Ayrı bir hesap kullan.")
  process.exit(1)
}

await db
  .update(users)
  .set({
    plan: "pro",
    emailVerified: sql`COALESCE(${users.emailVerified}, now())`,
    subscriptionCurrentPeriodStart: new Date(),
  })
  .where(eq(users.id, user.id))

console.log(`${email} Pro yapıldı.${user.totp ? " Uyarı: 2FA açık, inceleme için kapat." : ""}`)
