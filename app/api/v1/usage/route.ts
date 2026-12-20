import { ok, withActor } from "@/lib/api/v1/http"
import { getUsageSnapshot } from "@/lib/services/profile"

export const runtime = "nodejs"

export const GET = withActor(async (_req, actor) => ok(await getUsageSnapshot(actor.ctx)))
