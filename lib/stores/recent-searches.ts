"use client"

import * as React from "react"

import { useCurrentUser } from "@/components/providers/session-provider"
import { isBarcode } from "@/lib/products/types"

// Son aramalar hesapta; kayıt arama rotasında, burada iyimser görüntü ve silme. Liste kullanıcıya bağlı.

// Eski sürüm aramaları tarayıcıda tutuyordu; ilk girişte hesaba taşınıp silinir.
const LEGACY_KEY = "sepet:recent-searches"
const MAX = 8
const EMPTY: readonly string[] = []
const ENDPOINT = "/api/recent-searches"

let items: readonly string[] = EMPTY
let owner: string | null = null
const listeners = new Set<() => void>()

const keyOf = (q: string) => q.toLocaleLowerCase("tr")

function set(next: readonly string[]) {
  items = next
  for (const l of listeners) l()
}

function merge(front: readonly string[], back: readonly string[]) {
  const seen = new Set<string>()
  return [...front, ...back]
    .filter((q) => {
      const key = keyOf(q)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, MAX)
}

function readLegacy(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(LEGACY_KEY) ?? "[]")
    return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === "string") : []
  } catch {
    return []
  }
}

async function load(userId: string) {
  const legacy = readLegacy()
  try {
    const res = legacy.length
      ? await fetch(ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ queries: legacy }),
        })
      : await fetch(ENDPOINT, { cache: "no-store" })
    if (!res.ok || owner !== userId) return
    const data = (await res.json()) as { items: string[] }
    if (legacy.length) localStorage.removeItem(LEGACY_KEY)
    // Yükleme sürerken yapılan aramalar başta kalır.
    set(merge(items, data.items))
  } catch {}
}

export const recentSearches = {
  sync(userId: string | null) {
    if (userId === owner) return
    owner = userId
    set(EMPTY)
    if (userId) void load(userId)
  },
  add(query: string) {
    const value = query.trim().replace(/\s+/g, " ")
    if (!owner || value.length < 2 || isBarcode(value)) return
    set(merge([value], items))
  },
  remove(query: string) {
    set(items.filter((s) => keyOf(s) !== keyOf(query)))
    if (owner) void fetch(`${ENDPOINT}?q=${encodeURIComponent(query)}`, { method: "DELETE" }).catch(() => {})
  },
  subscribe(l: () => void) {
    listeners.add(l)
    return () => {
      listeners.delete(l)
    }
  },
}

export function useRecentSearches(): readonly string[] {
  const { user, loading } = useCurrentUser()
  const userId = user?.id ?? null
  React.useEffect(() => {
    if (!loading) recentSearches.sync(userId)
  }, [userId, loading])
  return React.useSyncExternalStore(recentSearches.subscribe, () => items, () => EMPTY)
}
