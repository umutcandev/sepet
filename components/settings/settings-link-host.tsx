"use client"

import * as React from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"

import { useCurrentUser } from "@/components/providers/session-provider"
import { loginDialog } from "@/lib/stores/login-dialog"
import { markAppClient } from "@/lib/stores/app-client"
import { SettingsDialog } from "./settings-dialog"
import { NAV_ITEMS, type TabKey } from "./search-registry"

const TABS = new Set<string>(NAV_ITEMS.map((n) => n.key))

// `?ayarlar=hesap&bolum=oturumlar` Ayarlar'ı ilgili sekmede açar (MCP derin
// bağlantıları, e-postalar). Parametre okununca adres çubuğundan silinir.
export function SettingsLinkHost() {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const { user, loading } = useCurrentUser()
  const [state, setState] = React.useState<{ tab: TabKey; target?: string } | null>(null)

  const tab = params?.get("ayarlar") ?? null
  const target = params?.get("bolum")?.replace(/[^a-z-]/g, "") || undefined
  const client = params?.get("istemci") ?? null
  const ready = Boolean(tab && !loading && user)

  React.useEffect(() => markAppClient(client), [client])

  // Yeni bir bağlantı geldiğinde diyaloğu aç (render sırasında türetilen durum).
  const linkKey = ready && tab && TABS.has(tab) ? `${tab}|${target ?? ""}` : null
  const [seenKey, setSeenKey] = React.useState<string | null>(null)
  if (linkKey !== seenKey) {
    setSeenKey(linkKey)
    if (linkKey) setState({ tab: tab as TabKey, target })
  }

  React.useEffect(() => {
    if (!tab || loading) return
    // Girişten sonra aynı bölüme dönülsün (Custom Tab'da oturum yokken açılan derin bağlantı).
    if (!user) {
      const qs = params?.toString()
      loginDialog.open(qs ? `${pathname ?? "/"}?${qs}` : undefined)
      return
    }
    const rest = new URLSearchParams(params?.toString() ?? "")
    rest.delete("ayarlar")
    rest.delete("bolum")
    rest.delete("istemci")
    const qs = rest.toString()
    router.replace(qs ? `${pathname}?${qs}` : (pathname ?? "/"), { scroll: false })
  }, [tab, user, loading, params, pathname, router])

  return (
    <SettingsDialog
      open={state !== null}
      onOpenChange={(open) => !open && setState(null)}
      initialTab={state?.tab ?? "genel"}
      initialTarget={state?.target}
    />
  )
}
