import "server-only"

import { McpToolError } from "./errors"
import { consumeConfirmCode, issueConfirmCode } from "./ids"
import type { McpContext, ToolOutput } from "./tool"

/**
 * Yıkıcı ve kamuya açan işlemler: ilk çağrı hiçbir şey değiştirmez, önizleme
 * ve onay_kodu döner. Kod kullanıcı + araç + kimlik kümesine bağlı, 5 dk, tek kullanımlık.
 * Önizleme dönerse null değil bir ToolOutput döner; işleme geçilecekse null.
 */
export async function confirmStep(
  ctx: McpContext,
  tool: string,
  ids: string[],
  code: string | undefined,
  preview: { action: string; items: Array<{ id: string; ad: string }> },
): Promise<ToolOutput | null> {
  if (!code) {
    const onay_kodu = issueConfirmCode(ctx.svc.userId, tool, ids)
    const list = preview.items.map((i) => `"${i.ad}"`).join(", ")
    return {
      data: {
        durum: "onay_gerekli",
        islem: preview.action,
        etkilenecekler: preview.items,
        onay_kodu,
        gecerlilik_saniye: 300,
      },
      text: `${preview.action}: ${list}. Bu listeyi kullanıcıya göster ve açık onay al. Kullanıcı onaylarsa aynı aracı aynı kimliklerle ve onay_kodu ile tekrar çağır. Onay yoksa çağırma.`,
    }
  }
  if (!(await consumeConfirmCode(ctx.svc.userId, tool, ids, code))) {
    throw new McpToolError(
      "onay_gerekli",
      "Onay kodu geçersiz, süresi dolmuş ya da başka kayıtlar için. Önce onay_kodu olmadan çağırıp yeni önizleme al.",
    )
  }
  return null
}
