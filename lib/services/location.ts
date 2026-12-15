import "server-only"
import { eq } from "drizzle-orm"
import { z } from "zod"

import { db, users } from "@/lib/db"
import { DEFAULT_LOCATION, type LocationContext } from "@/lib/location/context"
import { checkTurkeyLocation } from "@/lib/geo/turkey-bounds"
import type { ServiceCtx } from "./context"

export type SavedLocation = LocationContext & {
  label: string | null
  updatedAt: Date | null
}

/** Kayıtlı konum; yoksa null (varsayılana düşmek çağıranın kararı). */
export async function getLocationContextForUser(
  userId: string,
): Promise<SavedLocation | null> {
  const [row] = await db
    .select({
      lat: users.locationLat,
      lng: users.locationLng,
      distance: users.locationDistance,
      label: users.locationLabel,
      depotIds: users.selectedDepotIds,
      updatedAt: users.locationUpdatedAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (row?.lat == null || row.lng == null) return null
  return {
    latitude: Number(row.lat),
    longitude: Number(row.lng),
    distance: row.distance ?? DEFAULT_LOCATION.distance,
    depots: row.depotIds ?? [],
    label: row.label ?? null,
    updatedAt: row.updatedAt ?? null,
  }
}

export const saveLocationSchema = z.object({
  lat: z.number().refine(Number.isFinite, "geçersiz enlem").min(-90).max(90),
  lng: z.number().refine(Number.isFinite, "geçersiz boylam").min(-180).max(180),
  distance: z.number().int().min(1).max(10),
  label: z.string().max(300).nullable(),
  depotIds: z.array(z.string().max(64)).max(500),
})

export type SaveLocationInput = z.infer<typeof saveLocationSchema>

export type SaveLocationResult =
  | { ok: true }
  | { ok: false; error: "invalid" | "outside_turkey" | "swapped_coordinates" }

export async function saveLocation(
  ctx: ServiceCtx,
  input: SaveLocationInput,
): Promise<SaveLocationResult> {
  const parsed = saveLocationSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: "invalid" }
  const { lat, lng, distance, label, depotIds } = parsed.data

  const tr = checkTurkeyLocation(lat, lng)
  if (!tr.ok) return { ok: false, error: tr.reason }

  // numeric kolonlar string yazılır (Drizzle numeric mode).
  await db
    .update(users)
    .set({
      locationLat: String(lat),
      locationLng: String(lng),
      locationDistance: distance,
      locationLabel: label,
      selectedDepotIds: depotIds,
      locationUpdatedAt: new Date(),
    })
    .where(eq(users.id, ctx.userId))
  return { ok: true }
}
