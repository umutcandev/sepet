import type { MarketOption, MatchResult } from "@/lib/ai/schemas"
import { discountScopes, type DiscountScopeItem } from "@/lib/kiler/api"
import {
  DISCOUNT_SCOPES_MAX,
  type DiscountScope as KilerScope,
} from "@/lib/kiler/schemas"
import type { LocationContext } from "@/lib/location/context"
import { hasNationalPricing } from "@/lib/markets/registry"

// Kampanya işareti zincir geneli kampanyada da geliyor. Kampanyanın yalnız
// o şubeye mi zincirin tamamına mı ait olduğunu Kiler, zincirin başka bir
// şubesindeki fiyatla karşılaştırarak söyler.

export type DiscountScope = NonNullable<MarketOption["discountScope"]>

export const MAX_SCOPE_CHECKS = DISCOUNT_SCOPES_MAX

export type ScopeFetcher = (
  items: DiscountScopeItem[]
) => Promise<Array<{ productId: string; depotId: string; scope: KilerScope }>>

// Şubeye özel fiyatlanan marketlerde soru anlamsız; kapsamı zaten bilinen
// seçenek tekrar sorulmaz.
const needsCheck = (o: MarketOption): o is MarketOption & { depotId: string } =>
  o.regularPrice != null &&
  o.discountScope == null &&
  !!o.depotId &&
  hasNationalPricing(o.market)

export async function annotateDiscountScopes(
  matches: MatchResult[],
  fetchScopes: ScopeFetcher
): Promise<MatchResult[]> {
  const targets = new Map<string, DiscountScopeItem>()
  for (const m of matches) {
    for (const o of m.marketOptions) {
      const key = `${o.productId}|${o.depotId}`
      if (needsCheck(o) && !targets.has(key)) {
        targets.set(key, {
          productId: o.productId,
          depotId: o.depotId,
          price: o.packagePrice,
        })
      }
    }
  }
  if (targets.size === 0) return matches

  const scopes = new Map<string, DiscountScope>()
  try {
    const rows = await fetchScopes(
      [...targets.values()].slice(0, MAX_SCOPE_CHECKS)
    )
    for (const r of rows) {
      // "unknown": doğrulanamadı; kapsam boş kalır.
      if (r.scope !== "unknown")
        scopes.set(`${r.productId}|${r.depotId}`, r.scope)
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error(`[discount-scope] check failed ${message}`)
    return matches
  }
  if (scopes.size === 0) return matches

  return matches.map((m) => ({
    ...m,
    marketOptions: m.marketOptions.map((o) => {
      const scope = o.depotId
        ? scopes.get(`${o.productId}|${o.depotId}`)
        : undefined
      return scope ? { ...o, discountScope: scope } : o
    }),
  }))
}

/** Hata eşleşmeyi düşürmez; doğrulanamazsa eşleşmeler olduğu gibi döner. */
export function verifyDiscountScopes(
  matches: MatchResult[],
  loc: LocationContext,
  opts: { userId?: string; signal?: AbortSignal } = {}
): Promise<MatchResult[]> {
  return annotateDiscountScopes(matches, (items) =>
    discountScopes(items, loc, opts)
  )
}
