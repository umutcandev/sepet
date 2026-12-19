import { NextResponse } from "next/server"
import { z } from "zod"

import { requireActor } from "@/lib/auth/actor"
import { getLocationContextForUser } from "@/lib/services/location"
import { getRoute } from "@/lib/geo/directions"
import { haversineKm, MAX_ROUTE_STOPS } from "@/lib/geo/trip"

export const runtime = "nodejs"

// Başlangıç noktası istemciden alınmaz: kullanıcının kayıtlı konumu. Şubeler
// bu konuma yakın olmalı; uç başka yerler için ORS vekiline dönüşmesin.
const MAX_STOP_KM = 50

const point = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
})

const bodySchema = z.object({
  mode: z.enum(["car", "walk"]),
  stops: z.array(point).min(1).max(MAX_ROUTE_STOPS),
})

export async function POST(request: Request) {
  const actor = await requireActor(request)
  if (actor instanceof Response) return actor

  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid" }, { status: 400 })
  }
  const saved = await getLocationContextForUser(actor.userId)
  if (!saved) return NextResponse.json({ route: null })
  const home = { lat: saved.latitude, lng: saved.longitude }

  const { mode, stops } = parsed.data
  if (stops.some((s) => haversineKm(home, s) > MAX_STOP_KM)) {
    return NextResponse.json({ error: "too_far" }, { status: 400 })
  }

  const route = await getRoute(mode, home, stops, actor.userId)
  return NextResponse.json({ route })
}
