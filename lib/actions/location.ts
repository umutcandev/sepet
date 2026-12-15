"use server"

import { auth } from "@/auth"
import { webCtx } from "@/lib/services/context"
import {
  saveLocation,
  type SaveLocationInput,
  type SaveLocationResult,
} from "@/lib/services/location"

/** Haritada seçilen konumu, yarıçapı ve dahil edilecek şubeleri kaydeder. */
export async function saveUserLocation(
  input: SaveLocationInput,
): Promise<SaveLocationResult | { ok: false; error: "unauthorized" }> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "unauthorized" }
  return saveLocation(webCtx(session.user.id), input)
}
