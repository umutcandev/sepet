export const dynamic = "force-dynamic"

// Manifest yalnız www'yi tanımlar (apex www'ye yönlenir).
const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/

export function GET() {
  const packageName = process.env.ANDROID_PACKAGE_NAME?.trim()
  const raw = (process.env.ANDROID_CERT_SHA256 ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean)
  const fingerprints = raw.filter((s) => FINGERPRINT.test(s))
  if (fingerprints.length !== raw.length) {
    console.warn("[assetlinks] ANDROID_CERT_SHA256 içinde geçersiz parmak izi var")
  }

  const body =
    packageName && fingerprints.length > 0
      ? [
          {
            relation: ["delegate_permission/common.handle_all_urls"],
            target: {
              namespace: "android_app",
              package_name: packageName,
              sha256_cert_fingerprints: fingerprints,
            },
          },
        ]
      : []
  return Response.json(body, {
    headers: { "Cache-Control": "public, max-age=0, s-maxage=3600" },
  })
}
