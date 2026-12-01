import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { searchProducts } from "@/lib/kiler/api"
import { routeStatusOf } from "@/lib/kiler/client"
import { MAX_PAGE } from "@/lib/kiler/schemas"
import { getUserLocationContext } from "@/lib/auth/location"

export const runtime = "nodejs"

// Üst sınır Kiler'in sayfa tavanı: 40 sayfa × 24 = 960 ürün, hiçbir aramanın
// pratik derinliğinin çok üstünde.
function parsePage(raw: string | null): number {
  const n = Number(raw)
  if (!Number.isFinite(n)) return 0
  return Math.min(MAX_PAGE, Math.max(0, Math.trunc(n)))
}

export async function GET(request: Request) {
  const session = await auth()
  if (!session?.user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const url = new URL(request.url)
  const q = url.searchParams.get("q")?.trim() ?? ""
  const page = parsePage(url.searchParams.get("page"))
  // Üst sınır candidates rotasıyla ve Kiler'in sorgu sınırıyla aynı.
  if (q.length < 2 || q.length > 100) {
    return NextResponse.json({
      hits: [],
      cached: false,
      total: 0,
      page: 0,
      hasMore: false,
    })
  }

  try {
    const loc = await getUserLocationContext()
    const result = await searchProducts(q, loc, { page })
    return NextResponse.json(result)
  } catch (err) {
    // İç hata detayını client'a sızdırma — yalnız sunucu loguna yaz.
    console.error("[products/search] failed", err)
    return NextResponse.json(
      { error: "search_failed" },
      { status: routeStatusOf(err) }
    )
  }
}
