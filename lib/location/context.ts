/**
 * Tek bir fiyat sorgusunun konum bağlamı: koordinat + yarıçap (km) + dahil
 * edilecek şube ID'leri. `depots` doluysa fiyatlar tam o şubelerle sınırlanır;
 * boşsa şubeler koordinat ve yarıçaptan çözülür.
 */
export type LocationContext = {
  latitude: number
  longitude: number
  distance: number
  depots: string[]
}

/** Kullanıcının kayıtlı konumu yoksa kullanılan varsayılan (İstanbul, Sultanahmet). */
export const DEFAULT_LOCATION: LocationContext = {
  latitude: 41.0082,
  longitude: 28.9784,
  distance: 5,
  depots: [],
}
