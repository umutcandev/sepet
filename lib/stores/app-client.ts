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

function read(): boolean {
  try {
    return sessionStorage.getItem(KEY) === "android"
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
