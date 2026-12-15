"use client"

import * as React from "react"

import { Button } from "@/components/ui/button"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { useCurrentUser } from "@/components/providers/session-provider"
import { revokeAllSessions } from "@/lib/actions/sessions"
import { listConnectedAppsAction } from "@/lib/actions/connected-apps"

import { PanelHeader, SettingGroup, SettingRow } from "../settings-row"
import { SessionsTable } from "../account/sessions-table"
import { SecurityGroup } from "../account/security-group"
import { PasskeysGroup } from "../account/passkeys-group"
import { LinkedAccountsGroup } from "../account/linked-accounts-group"
import { DeleteAccountDialog } from "../account/delete-account-dialog"

// Hesap: tüm cihazlardan çıkış + hesap arşivleme, ardından aktif oturumlar tablosu.
export function AccountPanel() {
  const { clearClientSession } = useCurrentUser()
  const [signingOut, setSigningOut] = React.useState(false)
  const [askApps, setAskApps] = React.useState(false)

  const signOutEverywhere = (includeApps: boolean) => {
    setSigningOut(true)
    // Oturum istemcide tutulur: action'ın redirect'i gelmeden önce istemci
    // durumu temizlenmezse çıkış sonrası avatar/nav ekranda kalır.
    clearClientSession()
    void revokeAllSessions({ includeApps })
  }

  // Bağlı uygulama varsa onların da kesilip kesilmeyeceği sorulur.
  const startSignOut = async () => {
    setSigningOut(true)
    const res = await listConnectedAppsAction().catch(() => null)
    if (res && res.apps.length > 0) {
      setSigningOut(false)
      setAskApps(true)
      return
    }
    signOutEverywhere(false)
  }

  return (
    <div className="flex flex-col gap-8">
      <PanelHeader
        title="Hesap"
        description="Hesabını ve aktif oturumlarını buradan yönet."
      />

      <SettingGroup title="Hesap">
        <SettingRow
          title="Tüm cihazlardan çıkış yap"
          target="cikis"
          description="Tüm aktif oturumları kapatır, geçiş anahtarlarını silmez"
        >
          <Button
            variant="outline"
            size="sm"
            disabled={signingOut}
            onClick={() => void startSignOut()}
          >
            Çıkış yap
          </Button>
        </SettingRow>
        <SettingRow
          title="Hesabımı sil"
          target="hesap-sil"
          description="14 gün içinde girmezsen kalıcı silinir"
        >
          <DeleteAccountDialog />
        </SettingRow>
      </SettingGroup>

      <SecurityGroup />

      <PasskeysGroup />

      <LinkedAccountsGroup />

      <SettingGroup title="Aktif oturumlar" target="oturumlar">
        <SessionsTable />
      </SettingGroup>

      <AlertDialog open={askApps} onOpenChange={(o) => !signingOut && setAskApps(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Bağlı uygulamalar da kesilsin mi?</AlertDialogTitle>
            <AlertDialogDescription>
              Bağladığın yapay zekâ uygulamaları oturumlardan ayrı çalışır.
              İstersen onların erişimini de şimdi kaldırabilirsin.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="sm:flex-col-reverse sm:justify-start">
            <AlertDialogCancel disabled={signingOut}>Vazgeç</AlertDialogCancel>
            <Button
              variant="outline"
              disabled={signingOut}
              onClick={() => signOutEverywhere(false)}
            >
              Yalnız oturumları kapat
            </Button>
            <Button
              variant="destructive"
              disabled={signingOut}
              onClick={() => signOutEverywhere(true)}
            >
              Uygulamaları da kes
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
