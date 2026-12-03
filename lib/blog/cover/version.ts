// Kapağın içerik hash'i: kapak adresindeki `?v=` (bkz. coverUrl).
//
// Kapağı çizmek yazı başına ~0,7 sn sürüyor. /blog her istekte render edildiği
// için hash orada hesaplanınca soğuk açılış bütün kapakları baştan çiziyordu
// (10 yazıda ~9 sn). Bu yüzden velite derlemesinde bir kez hesaplanıp
// `post.coverVersion` olarak saklanır (velite.config.ts).
//
// Post tipine bağlı değil: velite.config.ts bunu içe aktarıyor, Post tipi de
// o config'ten çıkarılıyor; bağlansaydı tip döngüsel olurdu.
import type { CategoryId } from "../categories"
import { COVER_SIZE, design, hash32, render, type MotifType } from "./covergen"

export function coverVersion(post: {
  slug: string
  category: CategoryId
  coverVariant?: number
  coverMotif?: MotifType
}): string {
  const svg = render(
    design(post.slug, post.category, {
      width: COVER_SIZE.width,
      height: COVER_SIZE.height,
      variant: post.coverVariant,
      motif: post.coverMotif,
    })
  )
  return hash32(svg).toString(36)
}
