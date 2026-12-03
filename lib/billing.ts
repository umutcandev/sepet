// Yeni abonelik alımı açık (Polar'da "Sepet Pro - Aylık/Yıllık" satışta).
// Kapatmak için false yap: Pro düğmeleri pasifleşir, /api/checkout ana sayfaya
// ?abonelik=kapali ile döner; mevcut abonelerin portalı her durumda açık kalır.
// Kapatırken Polar'daki iki ürünü de arşivlemeyi unutma.
export const SUBSCRIPTIONS_OPEN = true

export const SUBSCRIPTIONS_CLOSED_MESSAGE = "Abonelikler tamamen kapalıdır."
