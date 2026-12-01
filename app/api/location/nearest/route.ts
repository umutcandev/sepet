import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { nearbyDepots } from "@/lib/kiler/api"
import { routeStatusOf } from "@/lib/kiler/client"

export const runtime = "nodejs"

export type { NearbyDepot } from "@/lib/kiler/api"

const clampDistance = (n: number) => Math.min(10, Math.max(1, Math.round(n)))

/**
 * Konum seçim modalı için canlı yakın şube listesi. Kiler token'ı yalnız
 * sunucuda olduğundan client doğrudan çağıramaz; bu route sunucudan çağırır.
 * Liste Kiler'de cache'lenir.
 */
export async function GET(request: Request) {
  const session = await auth()
  if (!session?.user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const url = new URL(request.url)
  const lat = Number(url.searchParams.get("lat"))
  const lng = Number(url.searchParams.get("lng"))
  const distance = clampDistance(Number(url.searchParams.get("distance")) || 10)

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  ) {
    return NextResponse.json({ error: "invalid_coords" }, { status: 400 })
  }

  try {
    return NextResponse.json({ depots: await nearbyDepots(lat, lng, distance) })
  } catch (err) {
    console.error("[location/nearest] failed", err)
    return NextResponse.json(
      { error: "nearest_failed" },
      { status: routeStatusOf(err) }
    )
  }
}
