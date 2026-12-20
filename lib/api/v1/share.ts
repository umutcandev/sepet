import "server-only"

import type { ShareActionError, ShareResult } from "@/lib/share/types"
import { absoluteUrl } from "@/lib/site"
import { sharePath, type ShareKind } from "@/lib/share/paths"
import { shareRetryAfter } from "@/lib/security/rate-limit"
import { fail, ok } from "./http"

const STATUS: Record<ShareActionError, number> = {
  unauthorized: 401,
  not_found: 404,
  empty: 422,
  too_large: 422,
  unsupported: 422,
  rate_limited: 429,
  failed: 500,
}

export async function shareResponse<T extends object>(
  userId: string,
  res: ShareResult<T>,
  map: (value: T) => unknown = (v) => v,
  status = 200,
): Promise<Response> {
  if (!res.ok && res.error === "rate_limited") {
    const retryAfter = await shareRetryAfter(userId).catch(() => 60)
    return fail(res.error, STATUS[res.error], undefined, { "Retry-After": String(retryAfter) })
  }
  if (!res.ok) return fail(res.error, STATUS[res.error])
  const { ok: _ok, ...value } = res
  return ok(map(value as unknown as T), status)
}

export function shareUrl(kind: ShareKind, token: string): string {
  return absoluteUrl(sharePath(kind, token))
}
