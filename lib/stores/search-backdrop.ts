"use client"

import * as React from "react"

// Ürün Ara zemini app-shell'de (header'ın arkasında), durumu sayfa yazıyor.
export type SearchBackdropMode = "idle" | "loading" | "settled"

let mode: SearchBackdropMode = "idle"
const modeListeners = new Set<() => void>()
const stirListeners = new Set<() => void>()

export const searchBackdrop = {
  setMode(next: SearchBackdropMode) {
    if (next === mode) return
    mode = next
    for (const l of modeListeners) l()
  },
  stir() {
    for (const l of stirListeners) l()
  },
  onStir(l: () => void) {
    stirListeners.add(l)
    return () => {
      stirListeners.delete(l)
    }
  },
}

const subscribe = (l: () => void) => {
  modeListeners.add(l)
  return () => {
    modeListeners.delete(l)
  }
}

export function useSearchBackdropMode() {
  return React.useSyncExternalStore(subscribe, () => mode, () => "idle" as const)
}
