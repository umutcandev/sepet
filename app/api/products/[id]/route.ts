import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { getProduct, getProductByBarcode } from "@/lib/kiler/api"
import { routeStatusOf } from "@/lib/kiler/client"
import { isBarcode } from "@/lib/products/types"
import { getUserLocationContext } from "@/lib/auth/location"

export const runtime = "nodejs"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth()
  if (!session?.user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const { id } = await params
  // Biçimsiz bir `%` dizisi decodeURIComponent'ı fırlatır; try dışında
  // kalsaydı yakalanmamış 500 dönerdi.
  let value: string
  try {
    value = decodeURIComponent(id).trim()
  } catch {
    return NextResponse.json({ error: "invalid_id" }, { status: 400 })
  }
  if (!value || value.length > 200) {
    return NextResponse.json({ error: "invalid_id" }, { status: 400 })
  }

  try {
    const loc = await getUserLocationContext()
    // Barkod (8-14 hane) → barkod akışı; aksi halde opak productId ile detay.
    // Hem barkod tarayıcı hem arama kartı tıklaması çalışır. Biçime uymayan
    // kimlik Kiler'e gitmez, "bulunamadı" sayılır.
    const detail = isBarcode(value)
      ? await getProductByBarcode(value, loc)
      : await getProduct(value, loc)
    if (!detail) {
      return NextResponse.json({ error: "not_found" }, { status: 404 })
    }
    return NextResponse.json({ detail })
  } catch (err) {
    // İç hata detayını client'a sızdırma — yalnız sunucu loguna yaz.
    console.error("[products/[id]] failed", err)
    return NextResponse.json(
      { error: "lookup_failed" },
      { status: routeStatusOf(err) }
    )
  }
}
