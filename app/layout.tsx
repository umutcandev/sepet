import type { Metadata, Viewport } from "next"
import { Suspense } from "react"

import "./globals.css"
import { AppShell } from "@/components/app-shell"
import { InlineScript } from "@/components/inline-script"
import { JsonLd } from "@/components/blog/json-ld"
import { siteGraphLd } from "@/lib/blog/jsonld"
import { LoginDialogHost } from "@/components/auth/login-dialog-host"
import { SettingsLinkHost } from "@/components/settings/settings-link-host"
import { ConsentDialogHost } from "@/components/mcp/consent-dialog-host"
import { LocationHost } from "@/components/location/location-host"
import { OnboardingHost } from "@/components/onboarding/onboarding-host"
import { PasskeyPromptHost } from "@/components/passkeys/passkey-prompt"
import { CheckoutResultHost } from "@/components/subscription/checkout-result-host"
import { AccountLinkResultHost } from "@/components/settings/account/account-link-result-host"
import { SessionProvider } from "@/components/providers/session-provider"
import { ThemeProvider } from "@/components/providers/theme-provider"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { SESSION_HINT_SCRIPT } from "@/lib/auth/session-snapshot"
import { APP_CLIENT_HINT_SCRIPT } from "@/lib/app-client-hint"
import { GUEST_NOTICE_HINT_SCRIPT } from "@/lib/guest-notices"
import { getLatestPosts } from "@/lib/blog"
import { cooperDisplay, geistMono, interSans } from "@/lib/fonts"
import { cn } from "@/lib/utils"

const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000")

const siteName = "Sepet"
const siteTitle = "Sepet - Yapay Zekâ Destekli Akıllı Alışveriş Asistanı"
const siteDescription =
  "Alışveriş listeni yaz, marketlerdeki en uygun fiyatları karşılaştır ve en ucuz sepeti saniyeler içinde oluştur."

export const viewport: Viewport = {
  // Klavye açıldığında Android Chrome içeriği örtmek yerine viewport'u küçültür;
  // tam ekran login'de (mobil) dvh davranışı iOS'un kaydırma davranışıyla tutarlı
  // kalır ve odaklanan input klavyenin altında kalmaz.
  interactiveWidget: "resizes-content",
}

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: siteTitle,
    template: "%s",
  },
  description: siteDescription,
  // Göreli "./" HER rotada o rotanın kendi yoluna çözülür (Next metadata
  // canonical'ı pathname'e göre çözer) — yani tek satır tüm sayfaları kapsar,
  // kök layout'un yolunu çocuklara MİRAS BIRAKMADAN. Blog sayfaları kendi
  // canonical'ını zaten açıkça veriyor (app/blog/**), onlar bunu ezer.
  // Apex trysepet.com → www yönlendirmesi olduğu için bu alan önemli: her
  // sayfa tek bir otoriter host bildirir.
  alternates: { canonical: "./" },
  openGraph: {
    type: "website",
    locale: "tr_TR",
    url: "/",
    siteName,
    title: siteTitle,
    description: siteDescription,
    images: [
      {
        url: "/brand/opengraph-image.png",
        width: 957,
        height: 410,
        alt: siteTitle,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: siteTitle,
    description: siteDescription,
    images: ["/brand/opengraph-image.png"],
  },
}

// Kök layout kasıtlı olarak `auth()`/cookie okumaz: böylece paylaşımlı rotalar
// (ana sayfa, blog, yasal sayfalar) statik/ISR olarak CDN'de cache'lenebilir.
// Kullanıcıya özel durum (avatar, konum, sohbet listesi) SessionProvider
// tarafından mount sonrası `/api/me`'den çekilir.
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  // Misafir sidebar'ındaki son 2 yazı; velite'tan gelir, cookie okumaz.
  const blogPosts = getLatestPosts(2).map((post) => ({
    title: post.title,
    permalink: post.permalink,
    authors: post.authors,
  }))
  return (
    <html
      lang="tr"
      suppressHydrationWarning
      className={cn("style-nova antialiased", interSans.variable, geistMono.variable, cooperDisplay.variable, "font-sans")}
    >
      <body>
        {/* Son bilinen oturum ipucunu ilk boyamadan önce <html data-session>'a
            yazar (next-themes'in tema scriptiyle aynı kalıp). Header/sidebar
            iki varyantı da render eder; globals.css'teki [data-session-*]
            kuralları yanlış olanı gizler → statik sayfada oturum flicker'ı
            yaşanmaz. Kaynak: lib/auth/session-snapshot.ts */}
        <InlineScript html={SESSION_HINT_SCRIPT} />
        <InlineScript html={GUEST_NOTICE_HINT_SCRIPT} />
        <InlineScript html={APP_CLIENT_HINT_SCRIPT} />
        {/* Site geneli kök JSON-LD: Organization + WebSite tek @graph içinde. */}
        <JsonLd data={siteGraphLd()} />
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          enableSystem
          disableTransitionOnChange
        >
          <TooltipProvider>
            <SessionProvider>
              <AppShell blogPosts={blogPosts}>{children}</AppShell>
              {/* useSearchParams okur → statik prerender'ın CSR bailout
                  vermemesi için Suspense sınırı (görünür fallback yok). */}
              <Suspense fallback={null}>
                <LoginDialogHost />
                <SettingsLinkHost />
                <ConsentDialogHost />
              </Suspense>
              <OnboardingHost />
              <PasskeyPromptHost />
              <LocationHost />
              <CheckoutResultHost />
              <AccountLinkResultHost />
              <Toaster position="top-right" richColors />
            </SessionProvider>
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
