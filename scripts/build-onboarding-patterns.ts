/**
 * Onboarding görsellerinin desenleri: public/onboarding/<adım>.svg.
 *
 * Desen çizilmiyor, blog kapak motoru (lib/blog/cover) üretiyor. Dosyada renk
 * yok, `onboarding-art.tsx` maske olarak kullanıp rengi kendisi veriyor.
 *
 * Kullanım: npx tsx scripts/build-onboarding-patterns.ts
 */
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { design } from "../lib/blog/cover/covergen"
import { makeField } from "../lib/blog/cover/sdf"
import type { MotifType } from "../lib/blog/cover/spec"
import { traceField } from "../lib/blog/cover/trace"

const SIZE = 560
const OUT = join(import.meta.dirname, "../public/onboarding")

const PATTERNS: Array<{ name: string; motif: MotifType; variant: number }> = [
  { name: "liste", motif: "waves", variant: 0 },
  { name: "fis", motif: "stripes", variant: 1 },
  { name: "yemek", motif: "citrus", variant: 1 },
  { name: "barkod", motif: "dots", variant: 0 },
  { name: "sepetler", motif: "weave", variant: 0 },
]

mkdirSync(OUT, { recursive: true })
PATTERNS.forEach(({ name, motif, variant }, i) => {
  const { field } = design(`onb-k${i}`, "urun", {
    width: SIZE,
    height: SIZE,
    motif,
    variant,
  }).motif
  const path = traceField(makeField(field, SIZE, SIZE), SIZE, SIZE, {
    step: 1.2,
    coarse: 6,
    tolerance: 0.5,
    margin: field.rough * 3 + field.warp * 0.2 + 0.03,
  })
  writeFileSync(
    join(OUT, `${name}.svg`),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}"><path fill-rule="evenodd" d="${path}"/></svg>\n`
  )
  console.log(name, `${Math.round(path.length / 1024)} KB`)
})
