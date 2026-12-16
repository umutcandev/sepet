import "server-only"
import { and, eq, isNull } from "drizzle-orm"

import { db, oauthGrants, users } from "@/lib/db"
import { MAX_ACTIVE_GRANTS, mcpAllowedFor, mcpEnabled, type Scope } from "./config"
import { resolveClient } from "./clients"
import { brandForClient } from "@/lib/mcp/client-brands"
import { countActiveGrants } from "./grants"
import { getAuthRequest } from "./requests"
import { getUserPlan } from "@/lib/usage/usage"

export type ConsentErrorCode =
  | "kapali"
  | "istemci_bulunamadi"
  | "gecersiz_yonlendirme"
  | "suresi_doldu"
  | "cok_fazla_istek"

export type ConsentClientView = {
  name: string
  /** Doğrulanmış marka (client-brands slug'ı); yoksa null. */
  brand: string | null
}

export type ConsentView =
  | { kind: "error"; code: ConsentErrorCode }
  | {
      kind: "login" | "unverified" | "not_allowed" | "grant_limit"
      client: ConsentClientView
    }
  | {
      kind: "consent"
      requestId: string
      client: ConsentClientView
      scopes: Scope[]
      plan: "free" | "pro"
      reconnect: boolean
    }

const ERROR_CODES: ReadonlySet<ConsentErrorCode> = new Set([
  "kapali",
  "istemci_bulunamadi",
  "gecersiz_yonlendirme",
  "suresi_doldu",
  "cok_fazla_istek",
])

/** Rıza dialog'unun durumu: istek + oturum + plan; hiçbir şeyi değiştirmez. */
export async function loadConsentView(
  params: { istek?: string; hata?: string },
  /** Oturumdaki kullanıcı (çağıran action auth() ile okur); yoksa null. */
  userId: string | null,
): Promise<ConsentView> {
  if (!mcpEnabled()) return { kind: "error", code: "kapali" }
  if (params.hata) {
    const code = params.hata as ConsentErrorCode
    return { kind: "error", code: ERROR_CODES.has(code) ? code : "suresi_doldu" }
  }
  const req = params.istek ? await getAuthRequest(params.istek) : null
  if (!req || !params.istek) return { kind: "error", code: "suresi_doldu" }
  const client = await resolveClient(req.clientId)
  if (!client) return { kind: "error", code: "istemci_bulunamadi" }

  const clientView: ConsentClientView = {
    name: client.name,
    brand:
      brandForClient({
        name: client.name,
        verifiedHost: client.verifiedHost,
        redirectUri: req.redirectUri,
      })?.slug ?? null,
  }

  if (!userId) return { kind: "login", client: clientView }

  const [user] = await db
    .select({ email: users.email, emailVerified: users.emailVerified })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!user) return { kind: "login", client: clientView }
  if (!user.emailVerified) return { kind: "unverified", client: clientView }
  if (!mcpAllowedFor({ id: userId, email: user.email })) {
    return { kind: "not_allowed", client: clientView }
  }

  const [existing] = await db
    .select({ id: oauthGrants.id })
    .from(oauthGrants)
    .where(
      and(
        eq(oauthGrants.userId, userId),
        eq(oauthGrants.clientId, client.clientId),
        isNull(oauthGrants.revokedAt),
      ),
    )
    .limit(1)
  if (!existing && (await countActiveGrants(userId)) >= MAX_ACTIVE_GRANTS) {
    return { kind: "grant_limit", client: clientView }
  }

  return {
    kind: "consent",
    requestId: params.istek,
    client: clientView,
    scopes: req.scopes,
    plan: await getUserPlan(userId),
    reconnect: Boolean(existing),
  }
}
