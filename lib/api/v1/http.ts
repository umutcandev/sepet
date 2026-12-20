import "server-only"
import type { z } from "zod"

import { requireActor, type Actor } from "@/lib/auth/actor"
import { ISSUER } from "@/lib/oauth/config"
import { logError } from "@/lib/ai/telemetry"

// Yalnız ekle: alan kaldırmak ya da adını değiştirmek eski uygulama sürümlerini bozar.

const NO_STORE = { "Cache-Control": "private, no-store" }

export function ok(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: NO_STORE })
}

export function noContent(): Response {
  return new Response(null, { status: 204, headers: NO_STORE })
}

export function fail(
  error: string,
  status: number,
  message?: string,
  headers: Record<string, string> = {},
): Response {
  return Response.json(
    { error, ...(message ? { message } : {}) },
    { status, headers: { ...NO_STORE, ...headers } },
  )
}

export const notFound = () => fail("not_found", 404)

type Handler<P> = (req: Request, actor: Actor, params: P) => Promise<Response>

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"])
const SITE_ORIGIN = new URL(ISSUER).origin

export function withActor<P = Record<string, never>>(handler: Handler<P>) {
  return async (req: Request, ctx: { params: Promise<P> }): Promise<Response> => {
    const actor = await requireActor(req)
    if (actor instanceof Response) return actor
    // Çerezle gelen yazma isteği yalnız kendi sitemizden (CSRF; SameSite=Lax'e ek olarak).
    if (
      actor.via === "cookie" &&
      !SAFE_METHODS.has(req.method) &&
      req.headers.get("origin") !== SITE_ORIGIN
    ) {
      return fail("forbidden_origin", 403)
    }
    try {
      return await handler(req, actor, await ctx.params)
    } catch (err) {
      logError(`[api/v1] ${req.method} ${new URL(req.url).pathname} failed`, err)
      return fail("internal_error", 500, "Bir sorun oluştu. Biraz sonra tekrar dene.")
    }
  }
}

const MAX_BODY_BYTES = 256 * 1024

export async function readBody<T extends z.ZodType>(
  req: Request,
  schema: T,
): Promise<{ ok: true; data: z.output<T> } | { ok: false; res: Response }> {
  const text = await req.text().catch(() => "")
  if (text.length > MAX_BODY_BYTES) return { ok: false, res: fail("payload_too_large", 413) }
  let raw: unknown
  try {
    raw = text ? JSON.parse(text) : {}
  } catch {
    return { ok: false, res: fail("invalid_json", 400) }
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) return { ok: false, res: fail("invalid_request", 400) }
  return { ok: true, data: parsed.data }
}

export function readQuery<T extends z.ZodType>(
  req: Request,
  schema: T,
): { ok: true; data: z.output<T> } | { ok: false; res: Response } {
  // Boş arama kutusu (?q=) parametre yokmuş gibi: düz liste döner, 400 değil.
  const raw = Object.fromEntries([...new URL(req.url).searchParams].filter(([, v]) => v.trim() !== ""))
  const parsed = schema.safeParse(raw)
  if (!parsed.success) return { ok: false, res: fail("invalid_request", 400) }
  return { ok: true, data: parsed.data }
}

export function page<T>(items: T[], hasMore: boolean, offset: number) {
  return { items, hasMore, nextOffset: hasMore ? offset + items.length : null }
}

const SEARCH_PAGE_SIZE = 50

/** Bir fazlası istenir; gelirse sonraki sayfa var. */
export const searchRange = (offset: number) => ({ offset, limit: SEARCH_PAGE_SIZE + 1 })

export function searchPage<T>(rows: T[], offset: number) {
  return page(rows.slice(0, SEARCH_PAGE_SIZE), rows.length > SEARCH_PAGE_SIZE, offset)
}
