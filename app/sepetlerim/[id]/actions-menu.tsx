"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { RiQuestionAnswerLine } from "@remixicon/react"

import { toast } from "@/components/ui/sonner"
import {
  RecordActionsMenu,
  type RecordActionLink,
} from "@/components/records/record-actions-menu"
import { ShareRecordDialog } from "@/components/records/share-record-dialog"
import { deleteBasket } from "@/lib/actions/baskets"
import type { ShareStatus } from "@/lib/share/types"

export function BasketActionsMenu({
  id,
  title,
  conversation,
  shareStatus,
}: {
  id: string
  title: string
  conversation: { id: string; title: string } | null
  shareStatus: ShareStatus
}) {
  const router = useRouter()
  const [shareOpen, setShareOpen] = React.useState(false)

  const links: RecordActionLink[] = []
  if (conversation) {
    links.push({
      label: "Sohbete git",
      href: `/asistan/${conversation.id}`,
      icon: <RiQuestionAnswerLine className="size-4" />,
      hint: conversation.title.trim() || null,
    })
  }

  return (
    <>
      <RecordActionsMenu
        links={links}
        onShare={() => setShareOpen(true)}
        deleteLabel="Sepeti sil"
        deleteTitle="Sepeti silmek istediğine emin misin?"
        deleteDescription="Sepet ve içindeki kalemler kalıcı olarak silinecek. Bu işlem geri alınamaz."
        onDelete={async () => {
          try {
            await deleteBasket(id)
            toast.success("Sepet silindi.")
            router.push("/sepetlerim")
            router.refresh()
            return true
          } catch (err) {
            console.error("[BasketActionsMenu] delete failed", err)
            toast.error("Sepet silinemedi.")
            return false
          }
        }}
      />
      <ShareRecordDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        kind="basket"
        recordId={id}
        title={title}
        initialStatus={shareStatus}
      />
    </>
  )
}
