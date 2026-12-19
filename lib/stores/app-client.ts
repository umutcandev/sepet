"use client"

import * as React from "react"

// Custom Tab `istemci=android` ile açılır; o sekmede satın alma gizlenir (Play politikası).

const KEY = "sepet:istemci"
const listeners = new Set<() => void>()

export function markAppClient(value: string | null | undefined): void {
  if (value !== "android") return
  try {
    sessionStorage.setItem(KEY, "android")
  } catch {}
  for (const l of listeners) l()
}

// Adres çubuğu da senkron okunur: işaret settings-link-host'un effect'ini beklemez, düğme bir an görünmez.
function read(): boolean {
  try {
    if (sessionStorage.getItem(KEY) === "android") return true
    if (new URLSearchParams(window.location.search).get("istemci") !== "android") return false
    sessionStorage.setItem(KEY, "android")
    return true
  } catch {
    return false
  }
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export function useIsAppClient(): boolean {
  return React.useSyncExternalStore(subscribe, read, () => false)
}
