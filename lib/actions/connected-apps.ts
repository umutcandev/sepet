"use server"

import { auth } from "@/auth"
import { webCtx } from "@/lib/services/context"
import * as svc from "@/lib/services/connected-apps"
import { MCP_RESOURCE } from "@/lib/oauth/config"

export type ConnectedAppRow = svc.ConnectedApp

/** Ayarlar > Uygulamalar: bağlı istemciler ve eklenecek sunucu adresi. */
export async function listConnectedAppsAction(): Promise<{
  apps: ConnectedAppRow[]
  serverUrl: string
} | null> {
  const session = await auth()
  if (!session?.user?.id) return null
  return {
    apps: await svc.listConnectedApps(webCtx(session.user.id)),
    serverUrl: MCP_RESOURCE,
  }
}

export async function revokeConnectedAppAction(id: string): Promise<{ ok: boolean }> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false }
  const n = await svc.revokeConnectedApps(webCtx(session.user.id), [id])
  return { ok: n > 0 }
}
