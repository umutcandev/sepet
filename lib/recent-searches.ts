import "server-only"

import { and, desc, eq, notInArray, sql } from "drizzle-orm"

import { db, recentSearches } from "@/lib/db"
import { isBarcode } from "@/lib/products/types"

export const RECENT_SEARCH_LIMIT = 8

const normalize = (raw: string) => raw.trim().replace(/\s+/g, " ").slice(0, 100)
const keyOf = (query: string) => query.toLocaleLowerCase("tr")

export async function listRecentSearches(userId: string): Promise<string[]> {
  const rows = await db
    .select({ query: recentSearches.query })
    .from(recentSearches)
    .where(eq(recentSearches.userId, userId))
    .orderBy(desc(recentSearches.searchedAt))
    .limit(RECENT_SEARCH_LIMIT)
  return rows.map((r) => r.query)
}

// Sıra verilen dizinin tersinden yazılır: ilk eleman en yeni olur.
export async function addRecentSearches(userId: string, raw: string[]) {
  const seen = new Set<string>()
  const queries = raw
    .map(normalize)
    .filter((q) => {
      const key = keyOf(q)
      if (q.length < 2 || isBarcode(q) || seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, RECENT_SEARCH_LIMIT)
  if (queries.length === 0) return

  const now = Date.now()
  await db
    .insert(recentSearches)
    .values(
      queries.map((query, i) => ({
        userId,
        query,
        queryKey: keyOf(query),
        searchedAt: new Date(now - i),
      }))
    )
    .onConflictDoUpdate({
      target: [recentSearches.userId, recentSearches.queryKey],
      set: {
        query: sql`excluded."query"`,
        searchedAt: sql`excluded."searchedAt"`,
      },
    })

  // Sınırın dışına düşenler tek ifadede silinir: eşzamanlı yazmada yeni satır korunur.
  await db.delete(recentSearches).where(
    and(
      eq(recentSearches.userId, userId),
      notInArray(
        recentSearches.queryKey,
        db
          .select({ key: recentSearches.queryKey })
          .from(recentSearches)
          .where(eq(recentSearches.userId, userId))
          .orderBy(desc(recentSearches.searchedAt))
          .limit(RECENT_SEARCH_LIMIT)
      )
    )
  )
}

export async function removeRecentSearch(userId: string, query: string) {
  await db
    .delete(recentSearches)
    .where(
      and(
        eq(recentSearches.userId, userId),
        eq(recentSearches.queryKey, keyOf(normalize(query)))
      )
    )
}
