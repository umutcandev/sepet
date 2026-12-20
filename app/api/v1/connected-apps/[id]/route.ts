import { noContent, notFound, withActor } from "@/lib/api/v1/http"
import { revokeConnectedApps } from "@/lib/services/connected-apps"

export const runtime = "nodejs"

export const DELETE = withActor<{ id: string }>(async (_req, actor, { id }) =>
  (await revokeConnectedApps(actor.ctx, [id])) > 0 ? noContent() : notFound(),
)
