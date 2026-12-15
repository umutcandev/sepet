"use client"

import * as React from "react"
import Image from "next/image"
import Link from "next/link"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import {
  RiAccountCircleLine,
  RiArrowLeftRightLine,
  RiCheckLine,
  RiDatabase2Line,
  RiEditLine,
  RiErrorWarningLine,
  RiPriceTag3Line,
  RiRefreshLine,
  RiSettings3Line,
  RiShieldCheckLine,
} from "@remixicon/react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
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
import { cn } from "@/lib/utils"

export type ErrorCode =
  | "kapali"
  | "istemci_bulunamadi"
  | "gecersiz_yonlendirme"
  | "suresi_doldu"
  | "cok_fazla_istek"

type ClientView = {
  name: string
  verifiedHost: string | null
  /** Doğrulanmış marka (client-brands slug'ı); yoksa null. */
  brand: string | null
  redirectHost: string
}

export type ConsentView =
  | { kind: "error"; code: ErrorCode }
  | {
      kind: "login" | "unverified" | "not_allowed" | "grant_limit"
      client: ClientView
    }
  | {
      kind: "consent"
      requestId: string
      client: ClientView
      scopes: Scope[]
      account: { name: string; email: string }
      plan: "free" | "pro"
      reconnect: boolean
    }

const ERRORS: Record<ErrorCode, { title: string; body: string }> = {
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
      Ayarlar &gt; Uygulamalar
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

export function ConsentCard({ view }: { view: ConsentView }) {
  return (
    <div className="flex w-full max-w-[420px] flex-col items-center rounded-xl bg-background px-6 pt-9 pb-7 text-center smooth-shadow-ring-lg">
      {view.kind === "error" ? (
        <Message
          visual={<Bridge client={null} state="broken" />}
          {...ERRORS[view.code]}
        />
      ) : view.kind === "consent" ? (
        <ConsentForm view={view} />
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
          {view.kind === "grant_limit" ? null : (
            <Button variant="outline" size="xl" className="w-full" asChild>
              <Link href="/">Ana sayfaya dön</Link>
            </Button>
          )}
        </Message>
      )}
    </div>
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
    <div className="flex w-full flex-col items-center">
      {visual}
      <h1 className="mt-6 text-[1.375rem] leading-tight font-medium tracking-[-0.02em] text-balance text-foreground">
        {title}
      </h1>
      <p className="mt-2 max-w-[320px] text-sm leading-[1.45] tracking-[-0.01em] text-pretty text-muted-foreground">
        {body}
      </p>
      {children ? <div className="mt-7 w-full">{children}</div> : null}
    </div>
  )
}

// İki uç arasında akan nokta: bağlantının yönünü anlatır. Kırık hâlde kesik çizgi durur.
function Bridge({
  client,
  state = "idle",
}: {
  client: ClientView | null
  state?: "idle" | "broken" | "linked"
}) {
  const reduceMotion = useReducedMotion()
  const flowing = state === "idle" && !reduceMotion
  return (
    <div className="flex items-center gap-2" aria-hidden>
      {/* Kare marka ikonu 1:1; kendi zemini ve köşesi var. */}
      <span className="relative size-14 shrink-0 overflow-hidden rounded-[18.25%] smooth-shadow-ring-xs">
        <Image
          src="/brand/dark-icon-sepet.svg"
          alt=""
          width={56}
          height={56}
          priority
          className="size-full dark:hidden"
        />
        <Image
          src="/brand/light-icon-sepet.svg"
          alt=""
          width={56}
          height={56}
          priority
          className="hidden size-full dark:block"
        />
      </span>
      <div className="relative flex h-6 w-16 items-center justify-center">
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
            className="absolute top-1/2 left-0 size-1.5 -translate-y-1/2 rounded-full bg-primary"
            animate={{ x: [0, 58, 0] }}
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
            <RiArrowLeftRightLine className="size-3.5" />
          )}
        </span>
      </div>
      {/* Marka sunucuda doğrulandıysa uygulama ikonu gibi karo, değilse nötr. */}
      <ClientBrandTile slug={client?.brand ?? null} />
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
  return (
    <AnimatePresence mode="wait" initial={false}>
      {done ? (
        <motion.div
          key="done"
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="w-full"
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
      ) : (
        <motion.div
          key="form"
          exit={{ opacity: 0, y: -4 }}
          className="flex w-full flex-col items-center"
        >
          <Bridge client={view.client} />
          <h1 className="mt-6 text-[1.375rem] leading-tight font-medium tracking-[-0.02em] text-balance text-foreground">
            {name}, Sepet hesabına {view.reconnect ? "yeniden " : ""}bağlanmak
            istiyor
          </h1>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
            {view.client.verifiedHost ? (
              <Badge variant="success">
                <RiShieldCheckLine />
                Doğrulanmış · {view.client.verifiedHost}
              </Badge>
            ) : (
              <Badge variant="warning">
                <RiErrorWarningLine />
                Doğrulanmamış uygulama · {view.client.redirectHost}
              </Badge>
            )}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            <span className="text-foreground">{view.account.email}</span>{" "}
            hesabıyla
          </p>

          <section className="mt-6 w-full text-left">
            <h2 className="text-xs font-medium text-muted-foreground">
              {name} şunları yapabilecek
            </h2>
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
                            className="h-4 px-1.5 text-[10px]"
                          >
                            Pro
                          </Badge>
                        ) : null}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {info.body}
                      </span>
                    </label>
                    {optional ? (
                      <Switch
                        id={id}
                        checked={on}
                        aria-label={info.title}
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
          </section>

          <p className="mt-4 w-full rounded-lg bg-muted/50 px-3 py-2.5 text-left text-xs leading-[1.45] text-muted-foreground">
            {view.plan === "pro"
              ? "Fiyat sorguları aylık MCP fiyat sorgusu hakkından düşer."
              : "Hesap, sepet, fiş ve sohbet yönetimini kullanabilirsin. Fiyat karşılaştırma araçları Sepet Pro gerektirir."}
          </p>

          {error ? (
            <FormError className="mt-4 w-full text-left">{error}</FormError>
          ) : null}

          <div className="mt-6 flex w-full flex-col gap-2">
            <Button
              variant="default"
              size="xl"
              className="w-full"
              disabled={busy !== null}
              onClick={approve}
            >
              {busy === "approve" ? <Spinner /> : null}
              İzin ver
            </Button>
            <Button
              variant="ghost"
              size="xl"
              className="w-full"
              disabled={busy !== null}
              onClick={deny}
            >
              {busy === "deny" ? <Spinner /> : null}
              Vazgeç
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
        </motion.div>
      )}
    </AnimatePresence>
  )
}
