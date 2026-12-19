import { NextResponse } from "next/server"
import { requireActor } from "@/lib/auth/actor"
import { getProduct, getProductByBarcode } from "@/lib/kiler/api"
import { routeStatusOf } from "@/lib/kiler/client"
import { isBarcode } from "@/lib/products/types"
import { getUserLocationContext } from "@/lib/auth/location"

export const runtime = "nodejs"

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const actor = await requireActor(request)
  if (actor instanceof Response) return actor

  const { id } = await params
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
    const loc = await getUserLocationContext(actor.userId)
    const detail = isBarcode(value)
      ? await getProductByBarcode(value, loc)
      : await getProduct(value, loc)
    if (!detail) {
      return NextResponse.json({ error: "not_found" }, { status: 404 })
    }
    return NextResponse.json({ detail })
  } catch (err) {
    console.error("[products/[id]] failed", err)
    return NextResponse.json(
      { error: "lookup_failed" },
      { status: routeStatusOf(err) }
    )
  }
}
