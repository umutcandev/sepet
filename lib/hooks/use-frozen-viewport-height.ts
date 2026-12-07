"use client"

import * as React from "react"

/**
 * Hero yüksekliğini `100svh`e değil, BİR KEZ ölçülen `--hero-vh`e bağlar.
 *
 * Kök layout `interactiveWidget: "resizes-content"` kullanıyor: klavye açılınca
 * `svh` dâhil bütün viewport birimleri küçülür ve hero çöker. Değer yalnız
 * GENİŞLİK değişince tazelenir; yalnız yüksekliğin değiştiği resize = klavye.
 * Ölçü `innerHeight` değil `100svh`: iOS Safari 26'da yüzen araç çubuğunun
 * arkasını dışarıda bırakır. JS yoksa sınıftaki `100svh` fallback'i devrede.
 */
export function useFrozenViewportHeight() {
  React.useEffect(() => {
    const root = document.documentElement
    const apply = () =>
      root.style.setProperty("--hero-vh", `${measureSmallViewport()}px`)

    let lastWidth = window.innerWidth
    apply()

    const onResize = () => {
      if (window.innerWidth === lastWidth) return
      lastWidth = window.innerWidth
      apply()
    }

    window.addEventListener("resize", onResize)
    return () => {
      window.removeEventListener("resize", onResize)
      root.style.removeProperty("--hero-vh")
    }
  }, [])
}

function measureSmallViewport() {
  const probe = document.createElement("div")
  probe.style.cssText =
    "position:absolute;top:0;height:100svh;width:0;visibility:hidden"
  document.body.appendChild(probe)
  const height = probe.getBoundingClientRect().height
  probe.remove()
  return height || window.innerHeight
}
