import { fileURLToPath } from "node:url"
import { dirname } from "node:path"

const __dirname = dirname(fileURLToPath(import.meta.url))

// Velite içerik katmanını (content/blog → .velite) Next başlamadan derle.
// Turbopack'te webpack plugin çalışmadığından önerilen yöntem budur; tek sefer
// çalışması için VELITE_STARTED guard'ı kullanılır (next.config birden çok kez
// yüklenebilir).
const isDev = process.argv.includes("dev")
const isBuild = process.argv.includes("build")
if (!process.env.VELITE_STARTED && (isDev || isBuild)) {
  process.env.VELITE_STARTED = "1"
  const { build } = await import("velite")
  await build({ watch: isDev, clean: !isDev })
}

const kilerImageHost = new URL(
  process.env.KILER_IMAGE_BASE || "https://kiler-img.trysepet.com"
).hostname

/** @type {import('next').NextConfig} */
const nextConfig = {
  turbopack: { root: __dirname },
  // Geçiş anahtarı rpID'sinin istemci kopyası (bkz. lib/auth/passkey-availability.ts).
  env: {
    NEXT_PUBLIC_PASSKEY_RP_ID: process.env.WEBAUTHN_RP_ID ?? "",
    NEXT_PUBLIC_PASSKEY_ORIGINS: process.env.WEBAUTHN_ORIGINS ?? "",
    NEXT_PUBLIC_PASSKEY_VERCEL_URL: process.env.VERCEL_URL ?? "",
  },
  experimental: {
    // Açıkken Vercel'in eski build cache'i `globals.css`in eski hâlini kullandı.
    turbopackFileSystemCacheForBuild: false,
    agentUpgrade: "security",
  },
  // Telefondan yerel ağ testi için (dev sunucusu /_next/* isteklerini engelliyor).
  allowedDevOrigins: ["192.168.1.*"],
  // Native/server-only paketler bundle'a girmez.
  serverExternalPackages: ["@node-rs/argon2", "nodemailer"],
  images: {
    // Yalnız optimize edilen kaynaklar; fazlası /_next/image'ı açık proxy yapar.
    remotePatterns: [{ protocol: "https", hostname: kilerImageHost }],
  },
  async headers() {
    return [
      {
        source: "/wasm/zxing_reader.wasm",
        headers: [
          {
            key: "Content-Type",
            value: "application/wasm",
          },
          {
            key: "Access-Control-Allow-Origin",
            value: "*",
          },
        ],
      },
      // Uzun önbellek yalnız public/ altındaki statik dosyalara.
      ...[
        "/:dir(brand|github|market-logos|onboarding|static)/:path*",
        "/blog/authors/:path*",
      ].map((source) => ({
        source,
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      })),
    ]
  },
}

export default nextConfig
