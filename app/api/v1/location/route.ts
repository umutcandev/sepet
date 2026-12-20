import { fail, ok, readBody, withActor } from "@/lib/api/v1/http"
import { locationPutSchema } from "@/lib/api/v1/schemas"
import { getLocationContextForUser, saveLocation } from "@/lib/services/location"
import { isOutsideTurkeyError, OUTSIDE_TURKEY_MESSAGE } from "@/lib/location/context"

export const runtime = "nodejs"

export const GET = withActor(async (_req, actor) =>
  ok({ location: await getLocationContextForUser(actor.userId) }),
)

export const PUT = withActor(async (req, actor) => {
  const body = await readBody(req, locationPutSchema)
  if (!body.ok) return body.res
  const res = await saveLocation(actor.ctx, body.data)
  if (!res.ok) {
    return fail(res.error, 400, isOutsideTurkeyError(res.error) ? OUTSIDE_TURKEY_MESSAGE : undefined)
  }
  return ok({ location: await getLocationContextForUser(actor.userId) })
})
