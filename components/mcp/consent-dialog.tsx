"use client"

import * as React from "react"
import Image from "next/image"
import Link from "next/link"
import { motion } from "motion/react"
import {
  RiAccountCircleLine,
  RiCheckLine,
  RiDatabase2Line,
  RiEditLine,
  RiErrorWarningLine,
  RiLinkM,
  RiPriceTag3Line,
  RiRefreshLine,
  RiSettings3Line,
} from "@remixicon/react"

import { Badge } from "@/components/ui/badge"
import { COMPACT_BADGE } from "@/components/assistant/compact-badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { FormError } from "@/components/ui/form-error"
import { ClientBrandTile } from "@/components/mcp/client-logo"
import { SudoDialog } from "@/components/settings/account/sudo-dialog"
import { loginDialog } from "@/lib/stores/login-dialog"
import { getSudoStateAction } from "@/lib/actions/sudo"
import type { ReauthMethods } from "@/lib/actions/passkeys"
import {
  approveAuthorizationAction,
  denyAuthorizationAction,
  type ConsentResult,
} from "@/lib/actions/oauth-consent"
import type { Scope } from "@/lib/oauth/config"
import type {
  ConsentClientView,
  ConsentErrorCode,
  ConsentView,
} from "@/lib/oauth/consent-view"
import { cn } from "@/lib/utils"

const ERRORS: Record<ConsentErrorCode, { title: string; body: string }> = {
  kapali: {
    title: "Bağlantılar yakında",
    body: "Yapay zekâ uygulamalarıyla bağlantı hazırlanıyor. Çok yakında burada olacak.",
  },
  istemci_bulunamadi: {
    title: "Uygulama tanınmadı",
    body: "Bağlanmak isteyen uygulamanın bilgileri doğrulanamadı. Bağlantıyı uygulamanın içinden yeniden başlat.",
  },
  gecersiz_yonlendirme: {
    title: "Dönüş adresi geçersiz",
    body: "Uygulamanın dönüş adresi kayıtlı adresle uyuşmuyor. Güvenliğin için bağlantı durduruldu.",
  },
  suresi_doldu: {
    title: "İsteğin süresi doldu",
    body: "Güvenliğin için bağlantı istekleri 15 dakika geçerli. Bağlantıyı uygulamanın içinden yeniden başlat.",
  },
  cok_fazla_istek: {
    title: "Çok fazla deneme",
    body: "Birkaç dakika bekleyip bağlantıyı yeniden başlat.",
  },
}

const APPS_SETTINGS_HREF = "/?ayarlar=uygulamalar&bolum=bagli-uygulamalar"

const GRANT_LIMIT_BODY = (
  <>
    En fazla 10 uygulama bağlayabilirsin.{" "}
    <Link
      href={APPS_SETTINGS_HREF}
      className="text-foreground underline underline-offset-2"
    >
      Ayarlar › Uygulamalar
    </Link>{" "}
    bölümünden birini kaldırıp tekrar dene.
  </>
)

const BLOCKED: Record<
  "unverified" | "not_allowed" | "grant_limit",
  { title: string; body: React.ReactNode }
> = {
  unverified: {
    title: "E-postanı doğrulaman gerekiyor",
    body: "Yapay zekâ uygulamalarına bağlanmadan önce hesabının e-posta adresini doğrulamalısın.",
  },
  not_allowed: {
    title: "Şimdilik kapalı beta",
    body: "Bu özellik şu an yalnız davet edilen hesaplarda açık.",
  },
  grant_limit: {
    title: "Bağlantı sınırına ulaştın",
    body: GRANT_LIMIT_BODY,
  },
}

type ScopeInfo = {
  icon: React.ComponentType<{ className?: string }>
  title: string
  body: string
  pro?: boolean
}

const SCOPE_INFO: Record<Scope, ScopeInfo> = {
  prices: {
    icon: RiPriceTag3Line,
    title: "Fiyat karşılaştırma",
    body: "Ürün arama, liste fiyatlama ve fiş karşılaştırma",
    pro: true,
  },
  "account.read": {
    icon: RiAccountCircleLine,
    title: "Hesap bilgileri",
    body: "Plan, kullanım ve kayıtlı konumu görme",
  },
  "data.read": {
    icon: RiDatabase2Line,
    title: "Sohbet, sepet ve fişler",
    body: "Kayıtlarını listeleme ve okuma",
  },
  "data.write": {
    icon: RiEditLine,
    title: "Kayıtları düzenleme",
    body: "Kaydetme, adlandırma, silme ve paylaşma",
  },
  "account.write": {
    icon: RiSettings3Line,
    title: "Hesap ayarları",
    body: "Konum, profil adı, oturumlar ve bağlı uygulamalar",
  },
  offline_access: {
    icon: RiRefreshLine,
    title: "Bağlantıyı açık tutma",
    body: "Her kullanımda yeniden onay istemez",
  },
}

const OPTIONAL: ReadonlySet<Scope> = new Set(["data.write", "account.write"])

/**
 * Ana sayfada açılan bağlantı dialog'u. Rıza formu yatay (solda kim/hangi
 * hesap, sağda izinler); hata ve engel durumları kompakt mesaj.
 */
export function ConsentDialog({
  view,
  hidden,
  onClose,
}: {
  view: ConsentView | null
  /** Giriş dialog'u açıkken bu dialog geri çekilir. */
  hidden: boolean
  onClose: () => void
}) {
  const isForm = view?.kind === "consent"
  return (
    <Dialog open={view !== null && !hidden} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        showCloseButton={!isForm}
        // Rıza bir karar ister: dışarı tıklama ya da Esc ile kapanmaz.
        onInteractOutside={isForm ? (e) => e.preventDefault() : undefined}
        onEscapeKeyDown={isForm ? (e) => e.preventDefault() : undefined}
        className={cn(
          "max-h-[calc(100dvh-2rem)] gap-0 p-0",
          // Form: gövde kayar, buton çubuğu altta sabit.
          isForm
            ? "flex flex-col overflow-hidden sm:max-w-[860px]"
            : "overflow-y-auto sm:max-w-[402px]"
        )}
      >
        {view === null ? null : view.kind === "consent" ? (
          <ConsentForm view={view} />
        ) : view.kind === "error" ? (
          <Message
            visual={<Bridge client={null} state="broken" />}
            {...ERRORS[view.code]}
          >
            <CloseButton />
          </Message>
        ) : view.kind === "login" ? (
          <Message
            visual={<Bridge client={view.client} />}
            title={`${view.client.name}, Sepet hesabına bağlanmak istiyor`}
            body="Devam etmek için Sepet hesabına giriş yap."
          >
            <Button
              variant="default"
              size="xl"
              className="w-full"
              onClick={() => loginDialog.open()}
            >
              Giriş yap
            </Button>
          </Message>
        ) : (
          <Message
            visual={<Bridge client={view.client} state="broken" />}
            {...BLOCKED[view.kind]}
          >
            {view.kind === "grant_limit" ? null : <CloseButton />}
          </Message>
        )}
      </DialogContent>
    </Dialog>
  )
}

function CloseButton() {
  return (
    <DialogClose asChild>
      <Button variant="outline" size="xl" className="w-full">
        Kapat
      </Button>
    </DialogClose>
  )
}

function Message({
  visual,
  title,
  body,
  children,
}: {
  visual: React.ReactNode
  title: string
  body: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <div className="flex w-full flex-col items-center px-6 pt-10 pb-8 text-center">
      {visual}
      <DialogTitle className="mt-6 text-[1.375rem] leading-tight font-medium tracking-[-0.02em] text-balance break-words text-foreground md:mt-5">
        {title}
      </DialogTitle>
      <DialogDescription className="mt-2 max-w-[320px] text-sm leading-[1.4] tracking-[-0.01em] text-pretty text-muted-foreground md:max-w-[300px]">
        {body}
      </DialogDescription>
      {children ? <div className="mt-7 w-full">{children}</div> : null}
    </div>
  )
}

// İki uç arasında akan nokta: bağlantının yönünü anlatır. Kırık hâlde kesik çizgi durur.
function Bridge({
  client,
  state = "idle",
}: {
  client: ConsentClientView | null
  state?: "idle" | "broken" | "linked"
}) {
  // Azaltılmış hareket CSS ile: useReducedMotion sunucuda null döner, hydration uyuşmaz.
  const flowing = state === "idle"
  return (
    <div className="flex items-center gap-2" aria-hidden>
      {/* Kare marka ikonu 1:1; kendi zemini ve köşesi var. */}
      <span className="relative size-12 shrink-0 overflow-hidden rounded-[18.25%] smooth-shadow-ring-xs">
        <Image
          src="/brand/dark-icon-sepet.svg"
          alt=""
          width={48}
          height={48}
          priority
          className="size-full dark:hidden"
        />
        <Image
          src="/brand/light-icon-sepet.svg"
          alt=""
          width={48}
          height={48}
          priority
          className="hidden size-full dark:block"
        />
      </span>
      <div className="relative flex h-6 w-14 items-center justify-center">
        <span
          className={cn(
            "absolute inset-x-0 top-1/2 h-px -translate-y-1/2",
            state === "broken"
              ? "bg-[repeating-linear-gradient(90deg,var(--border)_0_4px,transparent_4px_8px)]"
              : "bg-border"
          )}
        />
        {flowing ? (
          <motion.span
            className="absolute top-1/2 left-0 size-1.5 -translate-y-1/2 rounded-full bg-primary motion-reduce:hidden"
            animate={{ x: [0, 50, 0] }}
            transition={{ duration: 2.4, ease: "easeInOut", repeat: Infinity }}
          />
        ) : null}
        <span
          className={cn(
            "relative flex size-6 items-center justify-center rounded-full bg-background smooth-shadow-ring-xs",
            state === "linked" ? "text-primary" : "text-muted-foreground"
          )}
        >
          {state === "broken" ? (
            <RiErrorWarningLine className="size-3.5" />
          ) : state === "linked" ? (
            <RiCheckLine className="size-3.5" />
          ) : (
            <RiLinkM className="size-3.5" />
          )}
        </span>
      </div>
      {/* Marka sunucuda doğrulandıysa uygulama ikonu gibi karo, değilse nötr. */}
      <ClientBrandTile slug={client?.brand ?? null} className="size-12" />
    </div>
  )
}

const CONSENT_ERRORS: Record<
  Exclude<ConsentResult, { ok: true }>["error"],
  React.ReactNode
> = {
  unauthorized:
    "Oturumun kapanmış görünüyor. Sayfayı yenileyip tekrar giriş yap.",
  expired:
    "İsteğin süresi doldu. Bağlantıyı uygulamanın içinden yeniden başlat.",
  needs_sudo: "Kimliğini doğrulaman gerekiyor.",
  unverified_email: BLOCKED.unverified.body,
  not_allowed: BLOCKED.not_allowed.body,
  grant_limit: BLOCKED.grant_limit.body,
}

function ConsentForm({
  view,
}: {
  view: Extract<ConsentView, { kind: "consent" }>
}) {
  const [declined, setDeclined] = React.useState<Set<Scope>>(new Set())
  const [busy, setBusy] = React.useState<"approve" | "deny" | null>(null)
  const [error, setError] = React.useState<React.ReactNode>(null)
  const [done, setDone] = React.useState(false)
  const [sudo, setSudo] = React.useState<ReauthMethods | null>(null)

  const finish = (res: ConsentResult) => {
    if (res.ok) {
      setDone(true)
      window.location.assign(res.redirectTo)
      return
    }
    setBusy(null)
    setError(CONSENT_ERRORS[res.error])
  }

  const approve = async () => {
    setError(null)
    setBusy("approve")
    const res = await approveAuthorizationAction({
      requestId: view.requestId,
      declined: [...declined],
    })
    if (!res.ok && res.error === "needs_sudo") {
      const state = await getSudoStateAction()
      if (state) {
        setSudo(state.methods)
        return
      }
    }
    finish(res)
  }

  const deny = async () => {
    setError(null)
    setBusy("deny")
    finish(await denyAuthorizationAction(view.requestId))
  }

  const name = view.client.name
  if (done) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
      >
        <Message
          visual={
            <Bridge
              client={view.client}
              state={busy === "deny" ? "broken" : "linked"}
            />
          }
          title={busy === "deny" ? "Bağlantı reddedildi" : "Bağlantı kuruldu"}
          body={`${name} uygulamasına dönebilirsin. Bu sekmeyi kapatabilirsin.`}
        />
      </motion.div>
    )
  }

  return (
    <>
      {/* Gövde kayar; buton çubuğu dışarıda, altta sabit. */}
      <div className="grid min-h-0 flex-1 overflow-y-auto overscroll-contain md:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        {/* Sol: kim bağlanıyor ve plan notu. */}
        <div className="flex flex-col items-center gap-4 border-b bg-muted/40 p-6 text-center md:items-start md:border-r md:border-b-0 md:p-8 md:text-left">
          <Bridge client={view.client} />
          <div className="mt-1 flex flex-col gap-2">
            <DialogTitle className="text-[1.375rem] leading-tight font-medium tracking-[-0.02em] text-balance break-words text-foreground">
              {name}, Sepet hesabına {view.reconnect ? "yeniden " : ""}
              bağlanmak istiyor
            </DialogTitle>
            <DialogDescription className="text-sm leading-[1.4] text-pretty text-muted-foreground">
              {view.plan === "pro"
                ? "Fiyat sorguları aylık MCP fiyat sorgusu hakkından düşer."
                : "Hesap, sepet, fiş ve sohbet yönetimini kullanabilirsin. Fiyat karşılaştırma araçları Sepet Pro gerektirir."}
            </DialogDescription>
          </div>
        </div>

        {/* Sağ: izinler. */}
        <div className="flex flex-col p-6 md:p-8">
          <h3 className="text-xs font-medium text-muted-foreground">
            {name} şunları yapabilecek:
          </h3>
          <ul className="mt-2 flex flex-col divide-y divide-border">
            {view.scopes.map((scope) => {
              const info = SCOPE_INFO[scope]
              const Icon = info.icon
              const optional = OPTIONAL.has(scope)
              const on = !declined.has(scope)
              const id = `scope-${scope}`
              return (
                <li key={scope} className="flex items-center gap-3 py-2.5">
                  <span
                    className={cn(
                      "flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground transition-opacity",
                      !on && "opacity-50"
                    )}
                  >
                    <Icon className="size-4" />
                  </span>
                  <label
                    htmlFor={optional ? id : undefined}
                    className={cn(
                      "flex min-w-0 flex-1 flex-col",
                      !on && "opacity-60"
                    )}
                  >
                    <span className="flex items-center gap-1.5 text-sm">
                      {info.title}
                      {info.pro && view.plan !== "pro" ? (
                        <Badge
                          variant="secondary"
                          className={COMPACT_BADGE}
                        >
                          Pro
                        </Badge>
                      ) : null}
                    </span>
                    <span
                      id={`${id}-desc`}
                      className="text-xs text-muted-foreground"
                    >
                      {info.body}
                    </span>
                  </label>
                  {optional ? (
                    <Switch
                      id={id}
                      checked={on}
                      aria-label={info.title}
                      aria-describedby={`${id}-desc`}
                      onCheckedChange={(next) =>
                        setDeclined((prev) => {
                          const s = new Set(prev)
                          if (next) s.delete(scope)
                          else s.add(scope)
                          return s
                        })
                      }
                    />
                  ) : (
                    <RiCheckLine
                      className="size-4 shrink-0 text-primary"
                      aria-hidden
                    />
                  )}
                </li>
              )
            })}
          </ul>

          {error ? <FormError className="mt-4">{error}</FormError> : null}
        </div>
      </div>

      <div className="flex shrink-0 gap-2 border-t bg-muted/50 p-4 sm:justify-end">
        <Button
          variant="outline"
          size="lg"
          className="flex-1 sm:flex-none"
          disabled={busy !== null}
          onClick={deny}
        >
          {busy === "deny" ? <Spinner /> : null}
          Vazgeç
        </Button>
        <Button
          variant="default"
          size="lg"
          className="flex-1 sm:flex-none"
          disabled={busy !== null}
          onClick={approve}
        >
          {busy === "approve" ? <Spinner /> : null}
          İzin ver
        </Button>
      </div>

      {sudo ? (
        <SudoDialog
          open
          methods={sudo}
          onOpenChange={(open) => {
            if (!open) {
              setSudo(null)
              setBusy(null)
            }
          }}
          onVerified={() => {
            setSudo(null)
            void approve()
          }}
        />
      ) : null}
    </>
  )
}
