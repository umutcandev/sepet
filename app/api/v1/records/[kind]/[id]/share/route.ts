import { notFound, noContent, readBody, withActor } from "@/lib/api/v1/http"
import { recordKindSchema, shareCreateSchema, sharePatchSchema } from "@/lib/api/v1/schemas"
import { shareResponse, shareUrl } from "@/lib/api/v1/share"
import {
  getRecordShareStatus,
  setRecordShareFlags,
  shareRecord,
  unshareRecord,
  type RecordShareTarget,
} from "@/lib/services/shares"
import type { ShareInfo, ShareStatus } from "@/lib/share/types"

export const runtime = "nodejs"

type Params = { kind: string; id: string }

function target(params: Params): RecordShareTarget | null {
  const kind = recordKindSchema.safeParse(params.kind)
  return kind.success ? { kind: kind.data, recordId: params.id } : null
}

const withUrl = (t: RecordShareTarget, share: ShareInfo) => ({
  ...share,
  url: shareUrl(t.kind, share.token),
})

export const GET = withActor<Params>(async (_req, actor, params) => {
  const t = target(params)
  if (!t) return notFound()
  return shareResponse(actor.userId, await getRecordShareStatus(actor.ctx, t), ({ status }: { status: ShareStatus }) => ({
    authorName: status.authorName,
    share: status.share ? withUrl(t, status.share) : null,
  }))
})

export const POST = withActor<Params>(async (req, actor, params) => {
  const t = target(params)
  if (!t) return notFound()
  const body = await readBody(req, shareCreateSchema)
  if (!body.ok) return body.res
  const res = await shareRecord(actor.ctx, { ...t, ...body.data })
  return shareResponse(actor.userId, res, (v) => ({ share: withUrl(t, v.share), created: v.created }), res.ok && res.created ? 201 : 200)
})

export const PATCH = withActor<Params>(async (req, actor, params) => {
  const t = target(params)
  if (!t) return notFound()
  const body = await readBody(req, sharePatchSchema)
  if (!body.ok) return body.res
  return shareResponse(actor.userId, await setRecordShareFlags(actor.ctx, { ...t, ...body.data }))
})

export const DELETE = withActor<Params>(async (_req, actor, params) => {
  const t = target(params)
  if (!t) return notFound()
  const res = await unshareRecord(actor.ctx, t)
  return res.ok ? noContent() : shareResponse(actor.userId, res)
})
