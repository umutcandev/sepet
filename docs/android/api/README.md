# Sepet mobil API

Android uygulamasının bağlandığı uçlar. İstek gövdelerinin JSON Schema'ları `schemas/` altında (`pnpm api:schemas` ile Zod'dan üretilir, kaynak `lib/api/v1/schemas.ts`). Sohbet akışı ayrı: [chat-stream.md](./chat-stream.md).

## Kurallar

- Tüm istekler `Authorization: Bearer <access_token>` taşır. Uçlar web çerezini de kabul eder; Bearer varsa yalnız ona bakılır.
- Uygulama `User-Agent` olarak `Sepet/<sürüm> (Android <sürüm>; <üretici> <model>)` gönderir. Oturumlar listesinde cihaz adı buradan üretilir ("Sepet uygulaması · samsung SM-A546B · Android 16").
- Hata gövdesi `{ "error": "<kod>", "message"?: "<Türkçe metin>" }`. `message` varsa kullanıcıya gösterilebilir.
- `401`: token geçersiz, süresi dolmuş ya da oturum kapatılmış (web'den "oturumu kapat", şifre değişikliği, hesap silme). Bir kez yenile; yine 401 ise girişe dön.
- `429 { "error": "rate_limited" }` + `Retry-After` (saniye).
- `503 { "error": "temporarily_unavailable" }`: oturumu silme, `Retry-After` sonra tekrar dene.
- Listeler offset sayfalı: `{ items, hasMore, nextOffset }`. Bir sonraki sayfa için `?offset=<nextOffset>`. `q` ile arama da aynı biçimde sayfalanır (sayfa başına 50).
- **Yalnız ekle.** Alan kaldırmak ya da yeniden adlandırmak eski sürümleri bozar; gerekiyorsa `/api/v2`.

## Giriş (OAuth 2.1 + PKCE, Custom Tab)

| | |
|---|---|
| İstemci | `client_id=sepet-android` (gizli anahtar yok) |
| Dönüş adresi | `https://www.trysepet.com/oauth/android` (App Link) |
| Kaynak | `resource=https://www.trysepet.com/api` (MCP kaynağı istenemez) |
| Kapsamlar | `prices account.read account.write data.read data.write offline_access` |

1. Custom Tab: `/oauth/authorize?response_type=code&client_id=sepet-android&redirect_uri=...&code_challenge=...&code_challenge_method=S256&state=...&resource=...&scope=...&login_method=google|email[&prompt=login]`
   - Web oturumu son 10 dakikada açıldıysa rıza ekranı olmadan koda yönlenir.
   - Daha eskiyse oturum kapatılmaz, "Kimliğini doğrula" ekranı açılır; doğrulayınca akış koda devam eder, vazgeçerse giriş ekranına geçer.
   - Web oturumu yoksa giriş açılır: `google` doğrudan Google'a gider, `email` e-posta formunu açar, parametresiz hâli tüm yöntemleri gösterir. Giriş bitince akış aynı isteğe döner.
   - "Başka hesapla giriş" için `prompt=login` gönder: o tarayıcının web oturumu çerezi temizlenir ve giriş açılır (Google'da hesap seçici).
2. `POST /oauth/token` (`application/x-www-form-urlencoded`): `grant_type=authorization_code`, `code`, `code_verifier`, `client_id`, `redirect_uri`, `resource`. Bu istek bir cihaz oturumu açar; `User-Agent` bu istekten okunur.
3. Erişim token'ı 1 saat. `grant_type=refresh_token` ile yenile; yenileme token'ı her kullanımda döner (60 gün). Eski yenileme token'ı ikinci kez kullanılırsa oturum tümden kapanır. Yenilemeleri tek bir kilit arkasında sırala: aynı token'la eşzamanlı iki yenilemeden biri `invalid_grant` alır (30 sn içinde oturum kapanmaz, kazanan isteğin token'larını kullan).
4. Çıkış: `POST /oauth/revoke` (`token=<refresh_token>`, `client_id`). İzin ve cihaz oturumu birlikte kapanır.

App Link doğrulanmamışsa `/oauth/android` tarayıcıda açılır ve kodu göstermeden "uygulamaya dön" der.

## Uçlar

| Uç | Gövde / sorgu | Yanıt |
|---|---|---|
| `GET /api/v1/config` | kimliksiz | `schemas/app-config.json`. `minVersionCode` altındaysa "güncelleme gerekli", `maintenance` doluysa bakım ekranı. 60 sn önbellekli. |
| `GET /api/v1/me` | | `{ user, plan, subscription, sessionId }` |
| `PATCH /api/v1/me` | `profile-patch` | `{ name }`; geçersiz adda `400 invalid_name` + `message` |
| `POST /api/v1/me/avatar` | `avatar-set` (`publicUrl`: avatar yükleme tamamlama yanıtı) | `{ avatar }` |
| `DELETE /api/v1/me/avatar` | | `204`; sağlayıcı fotoğrafına döner |
| `POST /api/v1/me/onboarding` | | `204`; web ile ortak |
| `GET /api/v1/usage` | | kullanım anlık görüntüsü (plan ve kullanım ekranı) |
| `GET /api/v1/location` | | `{ location }` (yoksa `null`) |
| `PUT /api/v1/location` | `location-put` | `{ location }`; Türkiye dışı `400 outside_turkey` |
| `GET /api/v1/conversations` | `conversation-list-query` | sayfa |
| `DELETE /api/v1/conversations` | `id-list` | `{ deleted, ids }` |
| `GET /api/v1/conversations/:id` | | mesajlar, `savedBaskets`, `savedReceipts`, `status`, `starred`, `activeStreamId` |
| `PATCH /api/v1/conversations/:id` | `conversation-patch` | sohbet özeti |
| `POST /api/v1/conversations/:id/stop` | `{ streamId? }` | `202 { stopped, streamId }` ya da `{ stopped: false }` |
| `GET /api/v1/conversations/:id/stream` | | SSE ya da `204` |
| `PATCH /api/v1/conversations/:id/selection` | `selection` | Sepet Özeti'nde bir kalemin ürününü değiştirir; `{ matches, summary, text, savedBasketId }` |
| `POST /api/v1/conversations/:id/report` | `report-create` | `204`; aynı yanıt ikinci kez bildirilirse yine `204` |
| `GET·POST·PATCH·DELETE /api/v1/conversations/:id/share` | `share-create` / `share-patch` | `{ authorName, share }` / `{ share, created }`; `share.url` paylaşım adresi |
| `GET /api/v1/baskets` · `GET /api/v1/baskets/:id` | `basket-list-query` | sayfa / sepet ayrıntısı |
| `POST /api/v1/baskets` | `save-from-conversation` (`toolCallId`: `basketContext` adımı) | `201 { id }`; sınır dolduysa `409 storage_limit_reached` |
| `DELETE /api/v1/baskets` | `id-list` | `{ deleted, ids }` |
| `GET /api/v1/receipts` · `GET /api/v1/receipts/:id` | `receipt-list-query` | sayfa / fiş ayrıntısı |
| `POST /api/v1/receipts` | `save-from-conversation` (`toolCallId`: `receiptComparison` adımı) | `201 { id }` |
| `DELETE /api/v1/receipts` | `id-list` | `{ deleted, ids }` |
| `GET·POST·PATCH·DELETE /api/v1/records/:kind/:id/share` | `kind`: `basket` ya da `receipt` | sohbet paylaşımıyla aynı |
| `GET /api/v1/shares` | | `{ links, authorName, failed, truncated }` |
| `DELETE /api/v1/shares?scope=all\|conversation\|basket\|receipt` | | `{ deleted }` |
| `DELETE /api/v1/data/conversations\|baskets\|receipts` | | `{ deleted }` |
| `GET /api/v1/sessions` | | `{ items, currentSessionId }`; satırda `current` ve `app` |
| `DELETE /api/v1/sessions` | | `204`; bu cihaz dışındaki tüm oturumlar kapanır |
| `DELETE /api/v1/sessions/:id` | | `204` |
| `GET /api/v1/connected-apps` · `DELETE /api/v1/connected-apps/:id` | | yalnız MCP bağlantıları; `brand` dönüş adresinden tanınan marka, yoksa `null` (`clientName`'i uygulama kendisi seçer) |
| `POST /api/v1/uploads/receipt\|avatar` | `upload-sign` | `201` `upload-sign-response` |
| `POST /api/v1/uploads/receipt\|avatar/:uploadId/complete` | | `upload-complete-response` |

Paylaşım hataları: `404 not_found`, `422 empty|too_large|unsupported`, `429 rate_limited`.

Bildirme hataları: `400 invalid_request` (gövde), `400 invalid` (`:id` uuid değil), `404 not_found`, `429 rate_limited` + `Retry-After`, `500 failed`. `toolCallId`, yanıtın çıktısı gelmiş (ya da hata vermiş) **son** adımıdır; böyle bir adım yoksa Bildir gösterilmez. Durdurulan yanıt kayda birkaç an sonra girer, bu arada `404` dönebilir.

Mevcut uçlar da Bearer kabul eder: `/api/products/search`, `/api/products/candidates`, `/api/products/:id`, `/api/location/nearest`, `/api/location/reverse`, `/api/location/directions`, `/api/recent-searches`, `/api/assistant/chat`.

## Görsel yükleme

1. `POST /api/v1/uploads/receipt` `{ contentType, size }`. Görseli önce EXIF'siz yeniden kodla (JPEG/PNG/WebP, en fazla 8 MB). Aynı anda en fazla 5 tamamlanmamış yükleme: fazlası `429 too_many_open_uploads`.
2. Yanıttaki `uploadUrl`'e `PUT`, `headers` aynen. 5 dakika geçerli; farklı `Content-Type` ya da boyut `403` alır.
3. `POST /api/v1/uploads/receipt/:uploadId/complete` → `{ key, publicUrl }`. Hatalar:
   - `409 not_uploaded`: PUT henüz görünmüyor, tekrar dene.
   - `409 changed`: dosya kontrol sırasında yeniden yüklendi; baştan yükle.
   - `415 invalid_type`: dosyanın kendisi bildirilen türde değil.
   - `422 has_metadata`: EXIF/XMP var, yeniden kodlayıp baştan yükle.
   - `422 unreadable_image`: dosya okunamadı (bozuk ya da görüntü sonrasında ek veri var), yeniden kodlayıp baştan yükle.
   - `422 size_mismatch`: boyut imzadakiyle aynı değil.
   - `404 not_found`: süresi dolmuş ya da başkasının yüklemesi.

Avatar aynı akış (`/uploads/avatar`), ardından `POST /api/v1/me/avatar { publicUrl }`.

## Web'de kalan ayarlar (Custom Tab)

Şifre, iki adımlı doğrulama, geçiş anahtarları, bağlı hesaplar, veri dışa aktarma ve hesap silme web'de. Derin bağlantıya `istemci=android` ekle: o sekmede satın alma ve plan değişikliği düğmeleri gizlenir. Oturum yoksa giriş sonrası aynı bölüme dönülür.

| Ayar | Adres |
|---|---|
| Şifre | `/?ayarlar=hesap&bolum=sifre&istemci=android` |
| İki adımlı doğrulama | `/?ayarlar=hesap&bolum=iki-adimli-dogrulama&istemci=android` |
| Geçiş anahtarları | `/?ayarlar=hesap&bolum=gecis-anahtarlari&istemci=android` |
| Bağlı hesaplar | `/?ayarlar=hesap&bolum=bagli-hesaplar&istemci=android` |
| Veri dışa aktarma | `/?ayarlar=gizlilik&bolum=veri-disa-aktar&istemci=android` |
| Hesap silme | `/?ayarlar=hesap&bolum=hesap-sil&istemci=android` |

## Sunucu kurulumu

Yeni bir ortam kurulurken kod dışında yapılması gerekenler:

- **R2 lifecycle:** bucket'ta `incoming/` öneki için 1 günlük silme kuralı (R2 → bucket → Settings → Object lifecycle rules). Tamamlanmayan yüklemeler kendiliğinden silinir.
- **WAF:** herkese açık alan adında (`R2_PUBLIC_BASE_URL`) `incoming/` yolu engelli olmalı (Security → Security rules → Custom rule, işlem Block):
  `(http.host eq "<cdn alan adı>" and starts_with(http.request.uri.path, "/incoming/"))`
- **App Links:** `ANDROID_PACKAGE_NAME` ve `ANDROID_CERT_SHA256`; manifest yalnız `www` alan adını tanımlar.
- **Şema:** `pnpm db:push` (`conversation.activeStreamAt`, `oauth_grant.sessionId`, `content_report`).
- **Yanıt bildirimleri:** `REPORTS_EMAIL` tanımlı olmalı; boşsa bildirim kaydedilir ama e-posta gitmez.

## Yanıt bildirimlerini inceleme

Panel yok, Neon SQL Editor kullanılır. Sütun adları camelCase olduğu için çift tırnak şart. Bildirimler 90 gün sonra silinir.

```sql
select id, "createdAt", source, reason, note, prompt, answer
from content_report where status = 'open' order by "createdAt" desc;

update content_report set status = 'resolved' where id = '<bildirim no>';
```
