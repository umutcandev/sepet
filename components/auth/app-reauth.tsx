"use client"

import { SudoDialog } from "@/components/settings/account/sudo-dialog"
import type { ReauthMethods } from "@/lib/actions/passkeys"

// Uygulama girişi, eski bir web oturumuyla: doğrulayınca yetkilendirmeye dönülür;
// vazgeçen kullanıcı başka hesapla giriş ekranına geçer.
// /oauth/authorize bir route handler: istemci yönlendirmesi değil tam sayfa geçiş gerekir.
export function AppReauth({ back, methods }: { back: string; methods: ReauthMethods }) {
  return (
    <SudoDialog
      open
      methods={methods}
      onVerified={() => window.location.assign(back)}
      onOpenChange={(open) => {
        if (open) return
        const otherAccount = new URL(back, window.location.origin)
        otherAccount.searchParams.set("prompt", "login")
        window.location.assign(otherAccount)
      }}
    />
  )
}
