import { noContent, withActor } from "@/lib/api/v1/http"
import { completeOnboarding } from "@/lib/services/profile"

export const runtime = "nodejs"

export const POST = withActor(async (_req, actor) => {
  await completeOnboarding(actor.ctx)
  return noContent()
})
