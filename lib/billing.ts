// Yeni abonelik alımı açık (Polar'da "Sepet Pro - Aylık/Yıllık" satışta).
// Kapatmak için false yap: Pro düğmeleri pasifleşir, /api/checkout ana sayfaya
// ?abonelik=kapali ile döner; mevcut abonelerin portalı her durumda açık kalır.
// Kapatırken Polar'daki iki ürünü de arşivlemeyi unutma.
export const SUBSCRIPTIONS_OPEN = true

export const SUBSCRIPTIONS_CLOSED_MESSAGE = "Abonelikler tamamen kapalıdır."

// Vitrin fiyatı. Tahsil edilen tutar Polar'daki ürünlerden gelir; Polar'da
// fiyat değişirse burası elle güncellenmeli. KDV dahil: net_amount × 1,20 = total_amount.
export const MONTHLY_PRICE = 249
export const YEARLY_PRICE = 2490
