import { NextResponse } from "next/server"

import { getCurrentUser } from "@/lib/auth/session"
import { clearSessionCookies, hasSessionCookie } from "@/lib/auth/session-cookie"
import { listConversations } from "@/lib/actions/conversations"

// İstemci tarafı oturum kaynağı. Kök layout artık `auth()` okumadığı için
// ana sayfa/blog gibi paylaşımlı rotalar statik/ISR olarak CDN'de cache'lenir;
// kullanıcıya özel veri (SessionProvider) bu uçtan mount sonrası çekilir.
// Kimliğe bağlı olduğundan her zaman dinamik ve cache'siz servis edilir.
export const dynamic = "force-dynamic"

export async function GET() {
  const user = await getCurrentUser()
  const conversations = user ? await listConversations() : []
  // İptal edilmiş oturumun çerezi kalırsa sonraki OAuth girişi "oturum süresi doldu" ile reddedilir.
  if (!user && (await hasSessionCookie())) await clearSessionCookies()

  return NextResponse.json(
    { user, conversations },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}
