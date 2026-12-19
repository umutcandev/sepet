import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { auth } from "@/auth"
import { LoginForm } from "@/components/auth/login-form"
import { AppReauth } from "@/components/auth/app-reauth"
import { getSudoStateAction } from "@/lib/actions/sudo"
import { sanitizeCallback } from "@/lib/auth/callback"

export const metadata: Metadata = {
  title: "Giriş",
  robots: { index: false, follow: false },
}

// /oauth/authorize oturum yoksa buraya yollar; girişten sonra aynı isteğe dönülür.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ donus?: string; yontem?: string; dogrula?: string }>
}) {
  const { donus, yontem, dogrula } = await searchParams
  const back =
    typeof donus === "string" && donus.startsWith("/oauth/authorize?")
      ? sanitizeCallback(donus)
      : "/"
  const session = await auth()
  if (session?.user?.id) {
    const state = dogrula === "1" && back !== "/" ? await getSudoStateAction() : null
    if (!state || state.sudo) redirect(back)
    return <AppReauth back={back} methods={state.methods} />
  }

  return (
    <div className="flex min-h-[70dvh] w-full items-center justify-center px-4 py-8">
      <div className="w-full max-w-[402px] rounded-xl bg-background smooth-shadow-ring-lg">
        <LoginForm
          callbackUrl={back}
          initialStage={yontem === "email" ? "email-login" : "method"}
        />
      </div>
    </div>
  )
}
