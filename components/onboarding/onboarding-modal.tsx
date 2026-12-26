"use client"

import * as React from "react"
import { AnimatePresence, motion } from "motion/react"
import { RiArrowRightLine } from "@remixicon/react"

import {
  OnboardingArt,
  preloadOnboardingArt,
  type OnboardingArtId,
} from "@/components/onboarding/onboarding-art"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import { useIsMobile } from "@/hooks/use-mobile"
import { completeOnboarding } from "@/lib/actions/onboarding"

type Step = {
  title: string
  description: string
  art: OnboardingArtId
}

// Başlıklar 3, açıklamalar 12 kelime: adım değişince pencerenin boyu oynamasın.
const ONBOARDING_STEPS: Step[] = [
  {
    title: "Alışveriş listeni yaz",
    description:
      "Aklındakini yaz ya da söyle. Sepet kalemlere ayırıp gerçek market ürünleriyle eşler.",
    art: "liste",
  },
  {
    title: "Market fişini yükle",
    description:
      "Fişin fotoğrafını çek, ürünleri Sepet okusun. Ödediğini bugünkü en iyi fiyatlarla karşılaştırırsın.",
    art: "fis",
  },
  {
    title: "Yemeğin fotoğrafını paylaş",
    description:
      "Canın ne çektiyse fotoğrafını yükle. Sepet malzemelerini çıkarıp en uygun fiyatları bulur.",
    art: "yemek",
  },
  {
    title: "Ürünün barkodunu okut",
    description:
      "Ambalajdaki barkodu kameraya göster. Ürünün hangi markette kaça satıldığını yan yana görürsün.",
    art: "barkod",
  },
  {
    title: "Eski sepetlerine dön",
    description:
      "Kaydettiğin sepetler ve fişler menüde durur. Ne kadar tasarruf ettiğini de görürsün.",
    art: "sepetler",
  },
]

function OnboardingStepContent({
  step,
  currentStep,
  totalSteps,
  onNext,
  onSkip,
  onFinish,
  disabled,
}: {
  step: Step
  currentStep: number
  totalSteps: number
  onNext: () => void
  onSkip: () => void
  onFinish: () => void
  disabled: boolean
}) {
  const isLastStep = currentStep === totalSteps - 1

  return (
    <div className="flex flex-col">
      <AnimatePresence mode="wait">
        <motion.div
          key={currentStep}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.2 }}
        >
          <OnboardingArt id={step.art} />
          <div className="mt-4 space-y-1.5 px-1">
            <h3 className="cn-font-heading text-base leading-tight font-medium text-foreground">
              {step.title}
            </h3>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {step.description}
            </p>
          </div>
        </motion.div>
      </AnimatePresence>

      <div className="mt-6 flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5" aria-hidden>
          {Array.from({ length: totalSteps }).map((_, i) => (
            <motion.span
              key={i}
              className="h-2 rounded-full"
              animate={{
                width: i === currentStep ? 18 : 8,
                backgroundColor:
                  i === currentStep
                    ? "var(--foreground)"
                    : "color-mix(in srgb, var(--muted-foreground) 30%, transparent)",
              }}
              transition={{ type: "spring", stiffness: 400, damping: 25 }}
            />
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={onSkip}
            disabled={disabled}
          >
            Atla
          </Button>
          {isLastStep ? (
            <Button
              variant="default"
              size="sm"
              onClick={onFinish}
              disabled={disabled}
            >
              Başla
            </Button>
          ) : (
            <Button
              variant="default"
              size="sm"
              onClick={onNext}
              disabled={disabled}
            >
              İleri
              <RiArrowRightLine
                className="ml-1 h-3.5 w-3.5"
                data-icon="inline-end"
              />
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * Yalnızca OnboardingHost tarafından, kapı koşulu sağlandığında mount edilir
 * (bkz. onboarding-host.tsx). Bu yüzden `open` doğrudan true başlar: kapıyı
 * prop olarak alıp `useState(prop)` ile okumak, oturum asenkron geldiği için
 * modalı kalıcı olarak kapalıya kilitliyordu.
 */
export function OnboardingModal() {
  const isMobile = useIsMobile()
  const [open, setOpen] = React.useState(true)
  const [currentStep, setCurrentStep] = React.useState(0)
  const [isClosing, setIsClosing] = React.useState(false)

  React.useEffect(preloadOnboardingArt, [])

  const handleComplete = React.useCallback(async () => {
    if (isClosing) return
    setIsClosing(true)
    setOpen(false)
    try {
      await completeOnboarding()
    } catch {
      // Tamamlama isteği başarısız olsa bile modal'i tekrar açmıyoruz;
      // sonraki ziyarette getCurrentUser tekrar kontrol edecek.
    } finally {
      setIsClosing(false)
    }
  }, [isClosing])

  const handleNext = React.useCallback(() => {
    setCurrentStep((prev) => Math.min(prev + 1, ONBOARDING_STEPS.length - 1))
  }, [])

  if (!open) return null

  const stepContent = (
    <OnboardingStepContent
      step={ONBOARDING_STEPS[currentStep]}
      currentStep={currentStep}
      totalSteps={ONBOARDING_STEPS.length}
      onNext={handleNext}
      onSkip={handleComplete}
      onFinish={handleComplete}
      disabled={isClosing}
    />
  )

  if (isMobile) {
    return (
      <Drawer
        open={open}
        onOpenChange={(o) => {
          if (!o) handleComplete()
        }}
      >
        <DrawerContent>
          <div className="mx-auto w-full max-w-sm">
            <DrawerHeader className="sr-only">
              <DrawerTitle>Sepet&apos;e hoş geldin</DrawerTitle>
              <DrawerDescription>
                Hızlıca temel özellikleri keşfet
              </DrawerDescription>
            </DrawerHeader>
            <div className="px-4 pt-2 pb-6">{stepContent}</div>
          </div>
        </DrawerContent>
      </Drawer>
    )
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) handleComplete()
      }}
    >
      <DialogContent className="p-5 sm:max-w-md" showCloseButton={false}>
        <DialogHeader className="sr-only">
          <DialogTitle>Sepet&apos;e hoş geldin</DialogTitle>
          <DialogDescription>
            Hızlıca temel özellikleri keşfet
          </DialogDescription>
        </DialogHeader>
        {stepContent}
      </DialogContent>
    </Dialog>
  )
}
