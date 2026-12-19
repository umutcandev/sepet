import type { ServiceCtx } from "@/lib/services/context"

// Kimlik kararının saf hali (testlerde bağımlılıklar sahte verilir).

export type Actor = {
  userId: string
  ctx: ServiceCtx
  via: "cookie" | "bearer"
  grantId?: string
  /** Web'de çerez oturumunun sid'i, uygulamada token'ın cihaz oturumu. */
  sessionId?: string
}

export type ActorDeps = {
  /** Mobil API kaynağı için doğrulanmış token; aksi halde null. */
  verifyBearer: (
    token: string,
  ) => Promise<{ userId: string; grantId: string; sessionId: string | null } | null>
  cookieSession: () => Promise<{ userId: string; sid?: string | null } | null>
}

export function bearerToken(req: { headers: Headers }): string | null {
  return req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null
}

/** Bearer varsa yalnız ona bakılır (geçersizse çereze düşülmez); yoksa çerez oturumu. */
export async function resolveActor(
  req: { headers: Headers },
  deps: ActorDeps,
): Promise<Actor | null> {
  const token = bearerToken(req)
  if (token) {
    const access = await deps.verifyBearer(token)
    if (!access) return null
    return {
      userId: access.userId,
      ctx: { userId: access.userId, source: "web" },
      via: "bearer",
      grantId: access.grantId,
      sessionId: access.sessionId ?? undefined,
    }
  }
  const session = await deps.cookieSession()
  if (!session) return null
  return {
    userId: session.userId,
    ctx: { userId: session.userId, source: "web" },
    via: "cookie",
    sessionId: session.sid ?? undefined,
  }
}
