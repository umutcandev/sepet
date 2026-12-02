import { DEFAULT_LOCATION, type LocationContext } from "@/lib/location/context"
import { getCurrentUser } from "./session"

export async function getUserLocationContext(): Promise<LocationContext> {
  const user = await getCurrentUser()
  if (!user?.location) return DEFAULT_LOCATION
  return {
    latitude: user.location.lat,
    longitude: user.location.lng,
    distance: user.location.distance,
    depots: user.location.depotIds,
  }
}
