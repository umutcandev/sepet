export type LocationContext = {
  latitude: number
  longitude: number
  distance: number
  depots: string[]
}

export const OUTSIDE_TURKEY_MESSAGE =
  "Sepet şu an yalnız Türkiye'de çalışıyor. Haritada Türkiye içinde bir nokta seç."

/** saveUserLocation hatası Türkiye dışını mı anlatıyor. */
export function isOutsideTurkeyError(error: string | undefined): boolean {
  return error === "outside_turkey" || error === "swapped_coordinates"
}

export const DEFAULT_LOCATION: LocationContext = {
  latitude: 41.0082,
  longitude: 28.9784,
  distance: 5,
  depots: [],
}
