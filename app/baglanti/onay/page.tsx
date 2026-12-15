import type { Metadata } from "next"
import { and, eq, isNull } from "drizzle-orm"

import { auth } from "@/auth"
import { db, oauthGrants, users } from "@/lib/db"
import {
  MAX_ACTIVE_GRANTS,
  mcpAllowedFor,
  mcpEnabled,
} from "@/lib/oauth/config"
import { resolveClient } from "@/lib/oauth/clients"
import { brandForClient } from "@/lib/mcp/client-brands"
import { countActiveGrants } from "@/lib/oauth/grants"
import { getAuthRequest } from "@/lib/oauth/requests"
import { getUserPlan } from "@/lib/usage/usage"
import { ConsentCard, type ConsentView, type ErrorCode } from "./consent-card"

export const metadata: Metadata = {
  title: "Uygulama bağlantısı",
  robots: { index: false, follow: false },
}

export const dynamic = "force-dynamic"

const ERROR_CODES: ReadonlySet<ErrorCode> = new Set([
  "kapali",
  "istemci_bulunamadi",
  "gecersiz_yonlendirme",
  "suresi_doldu",
  "cok_fazla_istek",
])

function maskEmail(email: string | null): string {
  if (!email) return ""
  const [local, domain] = email.split("@")
  if (!domain) return email
  return `${local.slice(0, 2)}${local.length > 2 ? "•••" : ""}@${domain}`
}

async function loadView(params: {
  istek?: string
  hata?: string
}): Promise<ConsentView> {
  if (!mcpEnabled()) return { kind: "error", code: "kapali" }
  if (params.hata) {
    const code = params.hata as ErrorCode
    return {
      kind: "error",
      code: ERROR_CODES.has(code) ? code : "suresi_doldu",
    }
  }
  const req = params.istek ? await getAuthRequest(params.istek) : null
  if (!req || !params.istek) return { kind: "error", code: "suresi_doldu" }
  const client = await resolveClient(req.clientId)
  if (!client) return { kind: "error", code: "istemci_bulunamadi" }

  const clientView = {
    name: client.name,
    verifiedHost: client.verifiedHost,
    brand:
      brandForClient({
        name: client.name,
        verifiedHost: client.verifiedHost,
        redirectUri: req.redirectUri,
      })?.slug ?? null,
    redirectHost: (() => {
      try {
        const u = new URL(req.redirectUri)
        return u.host || u.protocol.replace(/:$/, "")
      } catch {
        return ""
      }
    })(),
  }

  const session = await auth()
  if (!session?.user?.id) return { kind: "login", client: clientView }
  const userId = session.user.id

  const [user] = await db
    .select({
      name: users.name,
      email: users.email,
      emailVerified: users.emailVerified,
    })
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
        isNull(oauthGrants.revokedAt)
      )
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
    account: { name: user.name ?? "", email: maskEmail(user.email) },
    plan: await getUserPlan(userId),
    reconnect: Boolean(existing),
  }
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ istek?: string; hata?: string }>
}) {
  const params = await searchParams
  const view = await loadView({
    istek: typeof params.istek === "string" ? params.istek : undefined,
    hata: typeof params.hata === "string" ? params.hata : undefined,
  })
  return (
    <div className="flex min-h-[70dvh] w-full items-center justify-center px-4 py-12">
      <ConsentCard view={view} />
    </div>
  )
}
