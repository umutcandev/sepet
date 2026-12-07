"use client"

import * as React from "react"

import { isBarcode } from "@/lib/products/types"

const KEY = "sepet:recent-searches"
const MAX = 8
const EMPTY: readonly string[] = []

let cache: readonly string[] | null = null
const listeners = new Set<() => void>()

function read(): readonly string[] {
  if (cache) return cache
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]")
    cache = Array.isArray(raw)
      ? raw.filter((s): s is string => typeof s === "string").slice(0, MAX)
      : EMPTY
  } catch {
    cache = EMPTY
  }
  return cache
}

function write(next: readonly string[]) {
  cache = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {}
  for (const l of listeners) l()
}

export const recentSearches = {
  add(query: string) {
    const value = query.trim().replace(/\s+/g, " ")
    if (value.length < 2 || isBarcode(value)) return
    const key = value.toLocaleLowerCase("tr")
    write(
      [
        value,
        ...read().filter((s) => s.toLocaleLowerCase("tr") !== key),
      ].slice(0, MAX)
    )
  },
  clear() {
    write(EMPTY)
  },
  subscribe(l: () => void) {
    listeners.add(l)
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY) return
      cache = null
      l()
    }
    window.addEventListener("storage", onStorage)
    return () => {
      listeners.delete(l)
      window.removeEventListener("storage", onStorage)
    }
  },
}

export function useRecentSearches(): readonly string[] {
  return React.useSyncExternalStore(recentSearches.subscribe, read, () => EMPTY)
}
