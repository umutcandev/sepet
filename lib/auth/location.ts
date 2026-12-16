import { auth } from "@/auth"
import { DEFAULT_LOCATION, type LocationContext } from "@/lib/location/context"
import { getLocationContextForUser } from "@/lib/services/location"

/** Web: konum yoksa varsayılana düşer. MCP bunu kullanmaz (konum_gerekli). */
export async function getUserLocationContext(): Promise<LocationContext> {
  const session = await auth()
  if (!session?.user?.id) return DEFAULT_LOCATION
  const saved = await getLocationContextForUser(session.user.id)
  if (!saved) return DEFAULT_LOCATION
  const { latitude, longitude, distance, depots } = saved
  return { latitude, longitude, distance, depots }
}
