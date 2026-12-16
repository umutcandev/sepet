import { NextResponse } from "next/server"

import { auth } from "@/auth"
import { reverseGeocode } from "@/lib/geo/reverse-geocode"

export const runtime = "nodejs"

export async function GET(request: Request) {
  const session = await auth()
  if (!session?.user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const url = new URL(request.url)
  const lat = Number(url.searchParams.get("lat"))
  const lng = Number(url.searchParams.get("lng"))
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  ) {
    return NextResponse.json({ error: "invalid_coords" }, { status: 400 })
  }

  const result = await reverseGeocode(lat, lng)
  return NextResponse.json({ label: result?.label ?? null })
}
