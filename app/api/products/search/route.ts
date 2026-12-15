import { after, NextResponse } from "next/server"
import { auth } from "@/auth"
import {
  PAGE_SIZE,
  POOL_PAGES,
  requestProductImages,
  searchProductDetails,
} from "@/lib/kiler/api"
import { routeStatusOf } from "@/lib/kiler/client"
import { getUserLocationContext } from "@/lib/auth/location"
import { addRecentSearches } from "@/lib/recent-searches"

export const runtime = "nodejs"

const POOL_SIZE = POOL_PAGES * PAGE_SIZE

function clampInt(raw: string | null, min: number, max: number, fallback: number) {
  const n = Number(raw)
  if (raw === null || !Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(n)))
}

// Market fiyatlı arama. `size` yoksa sonuç sayfasının havuzu (sıralama/filtre
// istemcide), varsa öneri listesinin tek küçük sayfası. `total` havuzla sınırlı:
// sonuç sayfası bundan fazlasını gösteremez; `more` aşımı söyler.
export async function GET(request: Request) {
  const session = await auth()
  if (!session?.user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const url = new URL(request.url)
  const q = url.searchParams.get("q")?.trim() ?? ""
  if (q.length < 2 || q.length > 100) {
    return NextResponse.json({ items: [], total: 0, more: false })
  }

  try {
    const loc = await getUserLocationContext()
    const size = url.searchParams.get("size")
    const { details, total, pendingImageIds } = await searchProductDetails(
      q,
      loc,
      size === null
        ? { pages: POOL_PAGES }
        : { pages: 1, pageSize: clampInt(size, 1, PAGE_SIZE, PAGE_SIZE) }
    )
    // Üretilmemiş görseller istenmezse hiç oluşmaz; istemci 404'te pes ederdi.
    if (pendingImageIds.length > 0) {
      after(() => requestProductImages(pendingImageIds))
    }
    // Son aramalar yalnız sonuç dönen sonuç sayfası aramasında yazılır (öneri listesi `size` taşır).
    if (size === null && details.length > 0 && session.user.id) {
      const userId = session.user.id
      after(() => addRecentSearches(userId, [q]).catch((err) => console.error("[recent-searches] add failed", err)))
    }
    return NextResponse.json({
      items: details,
      total: total === null ? null : Math.min(total, POOL_SIZE),
      more: total !== null && total > POOL_SIZE,
    })
  } catch (err) {
    console.error("[products/search] failed", err)
    return NextResponse.json(
      { error: "search_failed" },
      { status: routeStatusOf(err) }
    )
  }
}
