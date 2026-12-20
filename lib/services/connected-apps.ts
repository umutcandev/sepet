import "server-only"

import { isUuid } from "@/lib/utils"
import {
  listConnectedApps as listGrants,
  revokeGrants,
  type ConnectedApp,
  type RevokeReason,
} from "@/lib/oauth/grants"
import type { ServiceCtx } from "./context"

export type { ConnectedApp } from "@/lib/oauth/grants"

// Yalnız MCP bağlantıları; Sepet uygulaması girişleri Oturumlar'da yönetilir.
export async function listConnectedApps(ctx: ServiceCtx): Promise<ConnectedApp[]> {
  return listGrants(ctx.userId)
}

export async function revokeConnectedApps(
  ctx: ServiceCtx,
  ids: string[] | "all",
): Promise<number> {
  const reason: RevokeReason = ctx.source === "mcp" ? "mcp_tool" : "user"
  if (ids === "all") return revokeGrants(ctx.userId, "mcp", reason)
  return revokeGrants(ctx.userId, { mcpIds: ids.filter(isUuid) }, reason)
}
