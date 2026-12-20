import "server-only"
import { revalidatePath } from "next/cache"

// Uygulamadan yapılan değişiklik web'deki önbellekli sayfalara da yansısın (Server Action'larla aynı yollar).

export function revalidateConversations() {
  revalidatePath("/asistan", "layout")
  revalidatePath("/sohbetler")
}

export function revalidateBaskets(id?: string) {
  revalidatePath("/sepetlerim")
  if (id) revalidatePath(`/sepetlerim/${id}`)
}

export function revalidateReceipts(id?: string) {
  revalidatePath("/fis-gecmisi")
  if (id) revalidatePath(`/fis-gecmisi/${id}`)
}
