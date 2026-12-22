import type { Metadata } from "next"
import Link from "next/link"

import { Button } from "@/components/ui/button"
import { LEGAL_PRIVACY_EMAIL, LegalPageShell } from "@/components/legal/legal-content"

export const metadata: Metadata = {
  title: "Hesabını silmek",
  description: "Sepet hesabını nasıl silersin, hangi veriler silinir ve hangileri saklanır.",
}

// Play'in istediği, giriş yapmadan açılabilen hesap silme sayfası.
export default function Page() {
  return (
    <LegalPageShell title="Hesabını silmek" lastUpdated="23 Aralık 2026">
      <div className="space-y-4 text-sm leading-relaxed text-muted-foreground">
        <section className="space-y-2">
          <p>
            Sepet hesabını uygulamadan ya da web sitesinden silebilirsin. İki
            yolda da adımlar aynı.
          </p>
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>Sepet&apos;e giriş yap.</li>
            <li>Ayarlar › Hesap › Hesabımı sil adımına git.</li>
            <li>Kimliğini doğrulayıp silmeyi onayla.</li>
          </ol>
          <div className="pt-2">
            <Button asChild variant="default" size="default">
              <Link href="/?ayarlar=hesap&bolum=hesap-sil">Hesap silme adımına git</Link>
            </Button>
          </div>
        </section>
        <section className="space-y-2">
          <h2 className="font-medium text-foreground">Ne olur</h2>
          <p>
            Onayladığın anda tüm cihazlardaki oturumların kapanır, hesabına
            erişim durur. Etkin Pro aboneliğin yenilenmeyecek şekilde iptal
            edilir. 14 gün içinde giriş yaparsan hesabın geri açılır; yapmazsan
            süre dolunca kalıcı olarak silinir.
          </p>
        </section>
        <section className="space-y-2">
          <h2 className="font-medium text-foreground">Silinen veriler</h2>
          <p>
            Hesap bilgilerin (ad, e-posta, profil fotoğrafı, şifre özeti, iki
            adımlı doğrulama ve geçiş anahtarları), sohbet geçmişlerin, yanıt
            bildirimlerin, sepet ve fişlerin, yüklediğin görseller, konum
            tercihlerin, oturum kayıtların, bağlı uygulama izinlerin ve
            paylaştığın bağlantılar.
          </p>
        </section>
        <section className="space-y-2">
          <h2 className="font-medium text-foreground">Saklanan veriler</h2>
          <p>
            Ödeme ve fatura kayıtlarını vergi mevzuatı gereği Polar saklar; bu
            kayıtlardaki kişisel bilgilerin anonimleştirilir.
          </p>
        </section>
        <section className="space-y-2">
          <h2 className="font-medium text-foreground">Hesabına giremiyorsan</h2>
          <p>
            <a
              href={`mailto:${LEGAL_PRIVACY_EMAIL}`}
              className="text-foreground underline underline-offset-2"
            >
              {LEGAL_PRIVACY_EMAIL}
            </a>{" "}
            adresine yaz. Talebini 30 gün içinde sonuçlandırırız.
          </p>
        </section>
      </div>
    </LegalPageShell>
  )
}
