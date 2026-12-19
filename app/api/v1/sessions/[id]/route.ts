import { noContent, notFound, withActor } from "@/lib/api/v1/http"
import { revokeSession } from "@/lib/services/sessions"

export const runtime = "nodejs"

// Kendi oturumunu kapatan uygulama bir sonraki istekte 401 alır (çıkış için /oauth/revoke tercih edilir).
export const DELETE = withActor<{ id: string }>(async (_req, actor, { id }) => {
  if (id.length > 64) return notFound()
  return (await revokeSession(actor.ctx, id)) ? noContent() : notFound()
})
