# Sohbet akışı kontratı

Uygulama `POST /api/assistant/chat` yanıtını kendisi ayrıştırır. Yanıt AI SDK'nın UI Message Stream v1 protokolüdür: `text/event-stream`, her olay `data: <json>\n\n`, akışın sonu `data: [DONE]\n\n`. Yanıt başlığında `x-vercel-ai-ui-message-stream: v1` bulunur.

Örnek akışlar `fixtures/` altında. Gerçek turlardan kaydedilir:

```sh
STAGING_URL=https://<staging> pnpm staging:token          # Custom Tab akışını tarayıcıda yürütüp token alır
STAGING_URL=https://<staging> SEPET_TOKEN=... RECEIPT_IMAGE=./fis.jpg pnpm staging:fixtures
```

`error.sse` ve `quota-402.json` istenince tetiklenemediği için `pnpm api:fixtures` ile route'un chunk üreticilerinden (`lib/assistant/ui-chunks.ts`) üretilir; bu komut diğer dosyaları da kayıt yokken yer tutucu olarak üretir. Tek bir turu elle kaydetmek için:

```sh
curl -N https://www.trysepet.com/api/assistant/chat \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"message":{"id":"m1","role":"user","parts":[{"type":"text","text":"2 ekmek, 1 lt süt"}]}}' > text-list.sse
```

## İstek

```json
{
  "conversationId": "uuid, yeni sohbette yok",
  "message": { "id": "istemcinin ürettiği benzersiz id", "role": "user", "parts": [...], "metadata": {...} }
}
```

Şema `schemas/chat-turn.json`. Önceki mesajları sunucu veritabanından yükler; uygulama geçmiş göndermez ve eski biçimi (`messages` dizisi) kullanamaz (`400 invalid_payload`). Web eski biçimle çalışmaya devam eder.

`message.id` zorunludur (yoksa `400 invalid_payload`). Her mesaja benzersiz bir id ver ve yeniden denemede aynısını gönder: yanıt kaybolup istek tekrarlanırsa ikinci tur açılmaz, `409 duplicate_message` döner.

Kullanıcı mesajı dört türden biridir:

| Tür | `parts` | `metadata` |
|---|---|---|
| Metin | `[{ "type": "text", "text": "..." }]` (en fazla 4000 karakter) | yok |
| Fiş/yemek görseli | `[{ "type": "file", "mediaType": "image/jpeg", "url": "<publicUrl>", "filename": "<key>" }, { "type": "text", "text": "" }]` | yok |
| Sepet onayı | `[{ "type": "text", "text": "Sepeti onayladım." }]` | `{ "kind": "basketApproval", "payload": ... }` |
| Fiş onayı | `[{ "type": "text", "text": "..." }]` | `{ "kind": "receiptApproval", "payload": ... }` |

Görselin `url` ve `filename` değerleri `POST /api/v1/uploads/receipt/:id/complete` yanıtındaki `publicUrl` ve `key`'dir. Yalnız kullanıcının kendi `receipts/` klasöründeki adresler kabul edilir. `filename` gönderilmezse fiş onayında `receiptImageR2Key` boş kalır ve onay reddedilir.

Onay payload'ları uygulamanın en kırılgan kontratı. Şemalar `schemas/basket-approval-payload.json` ve `schemas/receipt-approval-payload.json`, kaynak `lib/assistant/approval-schemas.ts`. Kalem sayısı en fazla 100; sayılar sonlu olmalı. `rawName`, `searchQuery` ve `marketName` uzunsa sessizce kırpılır; diğer metin alanları (`note` 200, `purchaseDate` 64, `receiptImageUrl` 2048, `receiptImageR2Key` 512 karakter) sınırı aşarsa istek `invalid_payload` ile reddedilir.

- Sepet onayının `items`'ı, `parseShoppingList` çıktısındaki kalemlerin kullanıcının düzenlediği hâlidir (`rawName`, `searchQuery`, `quantity`, `unit`, isteğe bağlı `note`).
- Fiş onayının alanları `analyzeImage` çıktısından gelir: `receiptImageUrl`, `receiptImageR2Key`, `analysis.receipt` içindeki `marketName`, `purchaseDate`, `totalAmount` ve kalemler.

## Yanıt başlıkları ve durum kodları

| Kod | Gövde | Ne zaman |
|---|---|---|
| 200 | SSE | Tur başladı. `x-stream-id` başlığı akışın kimliği. |
| 400 | `{ "error": "invalid_json" \| "invalid_payload" \| "no_messages" \| "no_user_message" \| "no_input" \| "input_too_long" \| "invalid_image_url" }` | İstek geçersiz. Biçimsiz (UUID olmayan) `conversationId` de `invalid_payload` döner. |
| 401 | `{ "error": "unauthorized" }` | Token geçersiz, süresi dolmuş ya da oturum kapatılmış. Önce yenile, olmazsa girişe dön. |
| 402 | `fixtures/quota-402.json` | Aylık kota doldu. `metric`: `textMessages` ya da `imageAnalyses`. Uygulama satın alma göstermez, `resetAt`'i gösterir. |
| 404 | `{ "error": "conversation_not_found" }` | Sohbet yok ya da başkasının. |
| 409 | `{ "error": "turn_in_progress", "streamId" }` | Bu sohbette tur sürüyor. `GET .../stream` ile bağlan ya da durdur. |
| 409 | `{ "error": "duplicate_message", "conversationId": string \| null }` | Aynı `message.id` son 10 dakikada işlendi. Yeniden gönderme; sohbeti (`conversationId`) yükle. |
| 413 | `{ "error": "input_too_long" }` | Mesaj çok büyük. |
| 429 | `{ "error": "rate_limited" }` + `Retry-After` | Dakikada 10 tur sınırı. |
| 503 | `{ "error": "temporarily_unavailable" }` + `Retry-After` | Kimlik doğrulama altyapısı geçici olarak yok. Oturumu silme. |

## Chunk türleri

Bilinmeyen türü yok say. Yeni tür eklemek serbesttir; var olan bir türün alanını değiştirmek kırıcıdır.

| `type` | Alanlar | Not |
|---|---|---|
| `start` | `messageId` | Asistan mesajının istemci kimliği. Kayıttaki id farklıdır; eşleştirmek için `toolCallId` kullan. |
| `text-start`, `text-delta`, `text-end` | `id`, `delta` | Aynı `id`'deki delta'lar birleştirilir. |
| `reasoning-start`, `reasoning-delta`, `reasoning-end` | `id`, `delta` | Kullanıcıya gösterilen "Düşündüm" notu. |
| `tool-input-available` | `toolCallId`, `toolName`, `input` | Bir adım başladı (yükleniyor durumu). |
| `tool-output-available` | `toolCallId`, `output` | Adım bitti. |
| `tool-output-error` | `toolCallId`, `errorText` | Adım başarısız; `errorText` kullanıcıya gösterilebilir. |
| `data-conversation-id` | `data: { id, title }` | Yalnız yeni sohbette, ilk olaylardan biri. Bu id ile stop ve stream uçları çağrılır. |
| `data-conversation-title` | `data: { id, title }` | Yapay zekânın ürettiği başlık; gelmeyebilir. |
| `data-conversation-status` | `data: { id, status }` | `awaiting` (onay kartında bitti) ya da `completed`. Turun son olaylarından biri. |
| `data-lookup-progress` | `data: { id, phase, done, total }` | `id` = `lookupProducts` adımının `toolCallId`'si. `phase`: `search` ya da `match`. |
| `error` | `errorText` | Tur çöktü; akış kapanır. |
| `finish` | | Tur bitti. Ardından `data: [DONE]`. |

`data-*` olaylarının hepsi `transient: true` taşır: kayda girmez, sohbet yeniden yüklendiğinde gelmez.

## Araçlar (`toolName`) ve çıktıları

Tip kaynağı `lib/ai/schemas.ts`.

| `toolName` | `input` | `output` |
|---|---|---|
| `parseShoppingList` | `{ rawText }` | `BasketDraft`: `items[]`, isteğe bağlı `chatResponse`. Kalem varsa sepet onay kartı. |
| `analyzeImage` | `{ imageUrl }` | `{ analysis: ImageAnalysis, receiptImageUrl, receiptImageR2Key }`. `analysis.kind`: `receipt` (fiş onay kartı), `food` (`analysis.food.items` ile sepet onay kartı), `unknown`. |
| `lookupProducts` | `{ items: ParsedItem[] }` | `{ matches: MatchResult[] }` |
| `summarizeOptimization` | `{ matches }` | `OptimizationSummary` (tek market ve iki market sonucu) |
| `basketContext` | `{}` | `{ items, matches, summary }`. Bu adımın `toolCallId`'si `POST /api/v1/baskets` ile kaydetmede ve `PATCH /api/v1/conversations/:id/selection`'da kullanılır. |
| `receiptComparison` | `{}` | `{ comparison, receiptContext, summary, matches }`. `toolCallId`'si `POST /api/v1/receipts` ile kaydetmede kullanılır. |

## Turun akışı

- **Metin:** `parseShoppingList` → metin → durum `awaiting`.
- **Görsel:** `analyzeImage` → metin → durum `awaiting` (kalem çıktıysa) ya da `completed`.
- **Sepet onayı:** `lookupProducts` (ilerleme olaylarıyla) → `summarizeOptimization` → `basketContext` → metin → `completed`.
- **Fiş onayı:** `lookupProducts` → `summarizeOptimization` → `receiptComparison` → metin → `completed`.

## Bağlantı kopması, yeniden bağlanma ve durdurma

Uygulamanın turu bağlantıya bağlı değildir. Uygulama arka plana atılsa, ağ değişse ya da ekran kilitlense de tur sunucuda biter ve kaydedilir.

- **Yeniden bağlanma:** `GET /api/v1/conversations/:id/stream`. Tur sürüyorsa akış baştan itibaren yeniden gelir (aynı olaylar). Sürmüyorsa `204`; o zaman `GET /api/v1/conversations/:id` ile kayıtlı mesajları yükle. `503 stream_pending` + `Retry-After`: tur yeni başlıyor ya da akışa o an ulaşılamadı, belirtilen süre sonra tekrar dene.
- **Tur sürüyor mu:** `GET /api/v1/conversations/:id` yanıtındaki `activeStreamId` doluysa evet.
- **Durdurma:** `POST /api/v1/conversations/:id/stop`, isteğe bağlı gövde `{ "streamId": "<x-stream-id>" }`. Gövdede verilen akış artık güncel değilse `409 stale_stream`. Sunucu en geç ~1 sn içinde durur; açık bağlantıya durdurmadan sonra yalnız `data-conversation-status` ve `finish` gelir. Bağlantıyı kendin kesme, kesersen tur yine de durur ama son olayları kaçırırsın.
- Durdurulan turun kaydında, gösterilen part'lardan sonra `{ "type": "data-stopped" }` bulunur. Çıktısı gelmemiş adımlar kayda girmez.
- **Kota:** model çağrısından sonra durdurulan tur kotadan düşer. Model çağrısından önce durdurulan tur (onay turunda market araması sürerken) iade edilir. Bizim taraftaki hatalarda ve model yoğunluğunda (503/429) iade edilir.
- **Yeni sohbet:** bağlantı `data-conversation-id` gelmeden koparsa sohbet id'si bilinemez; sohbet listesini yenile (`GET /api/v1/conversations`).
