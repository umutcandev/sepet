"use client"

import * as React from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"

import { useCurrentUser } from "@/components/providers/session-provider"
import { useLoginDialog } from "@/lib/stores/login-dialog"
import { loadConsentViewAction } from "@/lib/actions/oauth-consent"
import type { ConsentView } from "@/lib/oauth/consent-view"
import { ConsentDialog } from "./consent-dialog"

// `/?baglanti=<istek>` ya da `/?baglanti_hata=<kod>` (bkz. /oauth/authorize)
// bağlantı dialog'unu ana sayfanın üstünde açar. Giriş yapılınca durum yeniden okunur.
export function ConsentDialogHost() {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const { user, loading } = useCurrentUser()
  const { open: loginOpen } = useLoginDialog()
  const [view, setView] = React.useState<ConsentView | null>(null)

  const istek = params?.get("baglanti") ?? null
  const hata = params?.get("baglanti_hata") ?? null
  const active = Boolean((istek || hata) && !loading)
  const userId = user?.id ?? null

  React.useEffect(() => {
    if (!active) return
    let live = true
    loadConsentViewAction({ istek: istek ?? undefined, hata: hata ?? undefined })
      .then((v) => live && setView(v))
      .catch(() => live && setView({ kind: "error", code: "suresi_doldu" }))
    return () => {
      live = false
    }
  }, [active, istek, hata, userId])

  const close = () => {
    setView(null)
    const rest = new URLSearchParams(params?.toString() ?? "")
    rest.delete("baglanti")
    rest.delete("baglanti_hata")
    const qs = rest.toString()
    router.replace(qs ? `${pathname}?${qs}` : (pathname ?? "/"), {
      scroll: false,
    })
  }

  return (
    <ConsentDialog
      view={active ? view : null}
      hidden={loginOpen}
      onClose={close}
    />
  )
}
