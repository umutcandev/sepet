import { fail, ok, readBody, withActor } from "@/lib/api/v1/http"
import { profilePatchSchema } from "@/lib/api/v1/schemas"
import { loadCurrentUser } from "@/lib/auth/session"
import { getSubscription, updateProfileName } from "@/lib/services/profile"

export const runtime = "nodejs"

// sessionId: uygulama Oturumlar ekranında kendi satırını ("Bu cihaz") işaretler.
export const GET = withActor(async (_req, actor) => {
  const [user, subscription] = await Promise.all([
    loadCurrentUser(actor.userId),
    getSubscription(actor.ctx),
  ])
  if (!subscription) return fail("unauthorized", 401)
  return ok({
    user,
    plan: subscription.plan,
    subscription,
    sessionId: actor.sessionId ?? null,
  })
})

export const PATCH = withActor(async (req, actor) => {
  const body = await readBody(req, profilePatchSchema)
  if (!body.ok) return body.res
  const res = await updateProfileName(actor.ctx, body.data.name)
  if (!res.ok) return fail("invalid_name", 400, res.error)
  return ok({ name: res.name })
})
