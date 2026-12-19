import { ok, withActor } from "@/lib/api/v1/http"
import { listConnectedApps } from "@/lib/services/connected-apps"

export const runtime = "nodejs"

export const GET = withActor(async (_req, actor) => ok({ items: await listConnectedApps(actor.ctx) }))
