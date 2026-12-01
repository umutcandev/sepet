import { DEFAULT_LOCATION, type LocationContext } from "@/lib/location/context"
import { getCurrentUser } from "./session"

/**
 * Giriş yapmış kullanıcının kayıtlı konumunu `LocationContext`'e çevirir.
 * Konum yoksa varsayılana düşer (graceful) — API patlamaz, sadece varsayılan
 * koordinatla çalışır. Client tarafı zaten `useRequireLocation` ile konum set
 * edilmeden konum-gerekli aksiyonları tetiklemez.
 */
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
