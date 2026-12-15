"use server"

import { eq } from "drizzle-orm"
import { z } from "zod"

import { auth } from "@/auth"
import { db, users } from "@/lib/db"
import { hasSudo } from "@/lib/auth/sudo"
import { ISSUER, OPTIONAL_SCOPES, SCOPES, mcpAllowedFor, type Scope } from "@/lib/oauth/config"
import { resolveClient } from "@/lib/oauth/clients"
import { upsertGrant } from "@/lib/oauth/grants"
import { buildRedirect } from "@/lib/oauth/redirect"
import { deleteAuthRequest, getAuthRequest, issueAuthCode } from "@/lib/oauth/requests"
import { loadConsentView, type ConsentView } from "@/lib/oauth/consent-view"

const viewSchema = z.object({
  istek: z.string().max(64).optional(),
  hata: z.string().max(40).optional(),
})

/** Ana sayfadaki rıza dialog'u için durum (oturum sunucuda okunur). */
export async function loadConsentViewAction(
  input: z.input<typeof viewSchema>,
): Promise<ConsentView> {
  const session = await auth()
  const parsed = viewSchema.safeParse(input)
  if (!parsed.success) return { kind: "error", code: "suresi_doldu" }
  return loadConsentView(parsed.data, session?.user?.id ?? null)
}

export type ConsentResult =
  | { ok: true; redirectTo: string }
  | {
      ok: false
      error:
        | "unauthorized"
        | "expired"
        | "needs_sudo"
        | "unverified_email"
        | "not_allowed"
        | "grant_limit"
    }

const approveSchema = z.object({
  requestId: z.string().max(64),
  /** Kullanıcının kapattığı isteğe bağlı kapsamlar. */
  declined: z.array(z.enum(SCOPES)).max(SCOPES.length),
})

/** İzin verir: sudo (son 10 dk içinde kimlik doğrulama) şart. */
export async function approveAuthorizationAction(
  input: z.input<typeof approveSchema>,
): Promise<ConsentResult> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "unauthorized" }
  const userId = session.user.id
  const parsed = approveSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: "expired" }

  const req = await getAuthRequest(parsed.data.requestId)
  if (!req) return { ok: false, error: "expired" }

  const [user] = await db
    .select({ email: users.email, emailVerified: users.emailVerified })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!user) return { ok: false, error: "unauthorized" }
  if (!user.emailVerified) return { ok: false, error: "unverified_email" }
  if (!mcpAllowedFor({ id: userId, email: user.email })) {
    return { ok: false, error: "not_allowed" }
  }
  // Çalınmış bir tarayıcı oturumuyla uzun ömürlü erişim üretilmesin.
  if (!(await hasSudo(userId, session.sid))) return { ok: false, error: "needs_sudo" }

  const client = await resolveClient(req.clientId)
  if (!client) return { ok: false, error: "expired" }

  const declined = new Set(parsed.data.declined.filter((s) => OPTIONAL_SCOPES.has(s)))
  const scopes = req.scopes.filter((s): s is Scope => !declined.has(s))

  const grant = await upsertGrant({
    userId,
    clientId: client.clientId,
    clientName: client.name,
    scopes,
    resource: req.resource,
  })
  if (!grant.ok) return { ok: false, error: "grant_limit" }

  const code = await issueAuthCode({
    userId,
    grantId: grant.grantId,
    clientId: client.clientId,
    redirectUri: req.redirectUri,
    codeChallenge: req.codeChallenge,
    resource: req.resource,
  })
  await deleteAuthRequest(parsed.data.requestId)

  return {
    ok: true,
    redirectTo: buildRedirect(req.redirectUri, {
      code,
      state: req.state ?? undefined,
      iss: ISSUER,
    }),
  }
}

export async function denyAuthorizationAction(requestId: string): Promise<ConsentResult> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "unauthorized" }
  const req = typeof requestId === "string" ? await getAuthRequest(requestId) : null
  if (!req) return { ok: false, error: "expired" }
  await deleteAuthRequest(requestId)
  return {
    ok: true,
    redirectTo: buildRedirect(req.redirectUri, {
      error: "access_denied",
      error_description: "Kullanıcı izin vermedi.",
      state: req.state ?? undefined,
      iss: ISSUER,
    }),
  }
}
