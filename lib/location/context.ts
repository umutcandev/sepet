export type LocationContext = {
  latitude: number
  longitude: number
  distance: number
  depots: string[]
}

export const DEFAULT_LOCATION: LocationContext = {
  latitude: 41.0082,
  longitude: 28.9784,
  distance: 5,
  depots: [],
}
