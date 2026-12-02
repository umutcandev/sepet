import { after, NextResponse } from "next/server"
import { auth } from "@/auth"
import { searchCandidatePool } from "@/lib/ai/tools"
import { requestProductImages } from "@/lib/kiler/api"
import { routeStatusOf } from "@/lib/kiler/client"
import { getUserLocationContext } from "@/lib/auth/location"
import type { Candidate } from "@/lib/ai/match-result"

export const runtime = "nodejs"

// `/api/products` altında: ürün aramalarının hız limiti burada da geçerli.
export async function GET(request: Request) {
  const session = await auth()
  if (!session?.user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const q = new URL(request.url).searchParams.get("q")?.trim() ?? ""
  if (q.length < 2 || q.length > 100) {
    return NextResponse.json({ products: [] })
  }

  try {
    const loc = await getUserLocationContext()
    const { hits } = await searchCandidatePool(q, loc)
    const products: Candidate[] = hits.map((d) => ({
      productId: d.productId,
      name: d.name,
      brand: d.brand,
      category: d.category,
      imageUrl: d.imageUrl,
      averagePrice: d.averagePrice,
      minPrice: d.minPrice,
      maxPrice: d.maxPrice,
      marketCount: d.marketCount,
      markets: d.markets,
    }))
    after(() => requestProductImages(products.map((p) => p.productId)))
    return NextResponse.json({ products })
  } catch (err) {
    console.error("[products/candidates] failed", err)
    return NextResponse.json(
      { error: "search_failed" },
      { status: routeStatusOf(err) },
    )
  }
}
