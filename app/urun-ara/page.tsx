import { ProductSearchPage } from "@/components/product-search-page"
import { SearchFeaturesSection } from "@/components/product-search/search-features-section"
import { SearchHighlights } from "@/components/product-search/search-highlights"
import { SiteFooter } from "@/components/site-footer"

export const metadata = {
  title: "Ürün Ara",
  description:
    "Binlerce market ürünü arasında fiyat karşılaştırması yap, en uygun ürünü bul.",
}

// `?q=` ile derin link: kayıt sayfalarındaki eşleşmeyen kalemler buraya bağlanır
// ve arama paylaşılabilir hale gelir.
const MAX_QUERY_LENGTH = 100

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>
}) {
  const { q } = await searchParams
  const initialQuery = typeof q === "string" ? q.slice(0, MAX_QUERY_LENGTH) : ""

  return (
    <ProductSearchPage
      initialQuery={initialQuery}
      // Boş ekranın altı ana sayfayla aynı kurgu: zemin rampası, kartlar, footer bandı.
      idleFooter={
        <section className="home-dark-ground relative z-20 -mt-24 md:-mt-28">
          <div aria-hidden data-home-dark-start className="absolute inset-x-0 top-0 h-px" />
          <div
            aria-hidden
            data-home-opaque-start
            className="absolute inset-x-0 top-[calc(var(--home-dark-start)+var(--home-dark-length))] h-px"
          />
          <SearchHighlights />
          <SearchFeaturesSection />
          <div className="bg-[linear-gradient(to_bottom,var(--home-base)_0%,color-mix(in_srgb,var(--home-base)_92%,black)_100%)]">
            <SiteFooter className="mt-0" />
          </div>
        </section>
      }
    />
  )
}
