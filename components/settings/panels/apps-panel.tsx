"use client"

import * as React from "react"

import { CopyField } from "@/components/mcp/copy-field"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/sonner"
import {
  listConnectedAppsAction,
  revokeConnectedAppAction,
  type ConnectedAppRow,
} from "@/lib/actions/connected-apps"

import { PanelHeader, SettingGroup } from "../settings-row"
import { ConnectedAppsTable } from "../account/connected-apps-table"
import { McpPlansInfo, McpPlansTable } from "../account/mcp-plans-table"

// Uygulamalar: MCP sunucu adresi + bağlı istemciler. Veri bir kez yüklenir.
export function AppsPanel() {
  const [data, setData] = React.useState<{
    apps: ConnectedAppRow[]
    serverUrl: string
  } | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [busyId, setBusyId] = React.useState<string | null>(null)

  React.useEffect(() => {
    let active = true
    listConnectedAppsAction()
      .then((res) => active && (res ? setData(res) : setFailed(true)))
      .catch(() => active && setFailed(true))
    return () => {
      active = false
    }
  }, [])

  const remove = async (row: ConnectedAppRow) => {
    setBusyId(row.id)
    try {
      const res = await revokeConnectedAppAction(row.id)
      if (!res.ok) throw new Error("failed")
      setData(
        (prev) =>
          prev && { ...prev, apps: prev.apps.filter((a) => a.id !== row.id) }
      )
      toast.success(`${row.clientName} bağlantısı kaldırıldı.`)
    } catch {
      toast.error("Bağlantı kaldırılamadı, lütfen tekrar dene.")
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <PanelHeader
        title="Uygulamalar"
        description="MCP sunucuna bağlanmış uygulamaları ve istemcileri yönet."
      />

      <SettingGroup title="Bağlantı adresi" target="mcp-adresi">
        <div className="pt-1">
          {data ? (
            <CopyField value={data.serverUrl} label="Adresi kopyala" />
          ) : failed ? (
            <p className="text-sm text-muted-foreground">
              Bağlantı adresi yüklenemedi. Lütfen tekrar dene.
            </p>
          ) : (
            <Skeleton className="h-9 w-full rounded-lg" />
          )}
        </div>
      </SettingGroup>

      <SettingGroup title="Bağlı uygulamalar" target="bagli-uygulamalar">
        {failed ? (
          <p className="text-sm text-muted-foreground">
            Bağlı uygulamalar yüklenemedi. Lütfen tekrar dene.
          </p>
        ) : (
          <div className="pt-1">
            <ConnectedAppsTable
              rows={data?.apps ?? null}
              busyId={busyId}
              onRemove={remove}
            />
          </div>
        )}
      </SettingGroup>

      <SettingGroup
        title="Planlara göre kullanım"
        titleAccessory={<McpPlansInfo />}
        target="mcp-planlar"
      >
        <div className="pt-1">
          <McpPlansTable />
        </div>
      </SettingGroup>
    </div>
  )
}
