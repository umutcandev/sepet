import "server-only"
import { NextResponse } from "next/server"

import { auth } from "@/auth"
import { APP_API_RESOURCE } from "@/lib/oauth/config"
import { verifyAccessToken } from "@/lib/oauth/tokens"
import { bearerToken, resolveActor, type Actor } from "./actor-core"

export type { Actor } from "./actor-core"
export { bearerToken } from "./actor-core"

/** Bearer yalnız mobil API kaynağına verilmiş token'la geçer. */
export function getActor(req: Request): Promise<Actor | null> {
  return resolveActor(req, {
    verifyBearer: (token) => verifyAccessToken(token, APP_API_RESOURCE),
    cookieSession: async () => {
      const session = await auth()
      return session?.user?.id ? { userId: session.user.id, sid: session.sid } : null
    },
  })
}

/** Doğrulama altyapısı (DB/Redis) düşerse 401 değil 503: istemci oturumu silmesin. */
export async function requireActor(req: Request): Promise<Actor | Response> {
  try {
    const actor = await getActor(req)
    if (actor) return actor
  } catch (err) {
    console.error("[auth] actor verification failed", err)
    return NextResponse.json(
      { error: "temporarily_unavailable" },
      { status: 503, headers: { "Retry-After": "5" } },
    )
  }
  return NextResponse.json(
    { error: "unauthorized" },
    {
      status: 401,
      headers: bearerToken(req) ? { "WWW-Authenticate": 'Bearer error="invalid_token"' } : {},
    },
  )
}
