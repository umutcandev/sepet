import type { Metadata } from "next"

import { AuthPageShell } from "@/components/auth/auth-page-shell"

export const metadata: Metadata = {
  title: "Uygulamaya dön",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

// App Link doğrulanmamışsa dönüş tarayıcıda açılır; adresteki kod sayfada gösterilmez.
export default function Page() {
  return (
    <AuthPageShell>
      <h1 className="mt-5 text-[1.375rem] leading-tight font-medium tracking-[-0.02em] text-foreground">
        Giriş tamamlandı
      </h1>
      <p className="mt-2 max-w-[300px] text-sm leading-[1.4] tracking-[-0.01em] text-muted-foreground">
        Sepet uygulamasına dönebilirsin. Uygulama kendiliğinden açılmadıysa bu
        sekmeyi kapatıp Sepet&apos;i yeniden aç.
      </p>
    </AuthPageShell>
  )
}
