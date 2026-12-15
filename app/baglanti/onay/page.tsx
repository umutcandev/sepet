import type { Metadata } from "next"
import { redirect } from "next/navigation"

export const metadata: Metadata = {
  title: "Uygulama bağlantısı",
  robots: { index: false, follow: false },
}

// Eski adres: bağlantı artık ana sayfada dialog olarak açılır.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ istek?: string; hata?: string }>
}) {
  const { istek, hata } = await searchParams
  if (typeof istek === "string") redirect(`/?baglanti=${encodeURIComponent(istek)}`)
  if (typeof hata === "string") redirect(`/?baglanti_hata=${encodeURIComponent(hata)}`)
  redirect("/")
}
