import "server-only"
import { createHash } from "node:crypto"
import { after } from "next/server"
import type { Ratelimit } from "@upstash/ratelimit"
import type { McpServer } from "@modelcontextprotocol/server"
import { z } from "zod"

import { db, mcpCallLogs } from "@/lib/db"
import { redis } from "@/lib/redis"
import type { Scope } from "@/lib/oauth/config"
import type { AccessContext } from "@/lib/oauth/tokens"
import type { ServiceCtx } from "@/lib/services/context"
import { getLocationContextForUser } from "@/lib/services/location"
import { PLAN_FEATURES, type Plan } from "@/lib/usage/limits"
import { getUserPlan, refundQuota, reserveQuota } from "@/lib/usage/usage"
import {
  mcpCatalogDailyLimiter,
  mcpCatalogLimiter,
  mcpLocationDailyLimiter,
  mcpLocationLimiter,
  mcpMeteredBurstLimiter,
  mcpReadLimiter,
  mcpWriteLimiter,
} from "@/lib/security/rate-limit"
import { logError } from "@/lib/ai/telemetry"
import { McpToolError, PLANS_URL, errorResult, type ToolResult } from "./errors"

export type McpContext = {
  svc: ServiceCtx
  access: AccessContext
  signal: AbortSignal
  /** Yalnız pro araçlarında dolu. */
  plan: Plan | null
}

export type ToolOutput = {
  data: Record<string, unknown>
  text: string
  /** Kısmi servis hatası: tekrar önbelleğine yazılmaz. */
  noCache?: boolean
}

type LimitClass = "catalog" | "read" | "write" | "location" | "metered"

export type ToolDef<S extends z.ZodObject = z.ZodObject> = {
  name: string
  title: string
  description: string
  input: S
  annotations: {
    readOnlyHint: boolean
    destructiveHint: boolean
    idempotentHint: boolean
    openWorldHint: boolean
  }
  scope: Scope
  limit: LimitClass
  /** Canlı fiyat/katalog: yalnız Pro. */
  pro?: boolean
  /** Aylık mcpLookups kotasından 1 birim düşer. */
  metered?: boolean
  /** Tekrar anahtarına giren girdi (varsayılan: tamamı). */
  idemInput?: (input: z.output<S>) => unknown
  /** Önbellekten dönen sonuç da dahil, çıktıyı isteğe göre biçimler. */
  present?: (data: Record<string, unknown>, input: z.output<S>) => Record<string, unknown>
  run: (input: z.output<S>, ctx: McpContext) => Promise<ToolOutput>
}

export function defineTool<S extends z.ZodObject>(def: ToolDef<S>): ToolDef<S> {
  return def
}

const LIMITERS: Record<LimitClass, Ratelimit[]> = {
  catalog: [mcpCatalogLimiter, mcpCatalogDailyLimiter],
  read: [mcpReadLimiter],
  write: [mcpWriteLimiter],
  location: [mcpLocationLimiter, mcpLocationDailyLimiter],
  metered: [mcpMeteredBurstLimiter],
}

const IDEM_TTL_S = 15 * 60
const MAX_OUTPUT_CHARS = 40_000
// Günlük toplam eşleştirme turu tavanı: LLM bütçesini korur, kota yakmaz.
const DAILY_MATCH_CAP = Number(process.env.MCP_DAILY_MATCH_CAP) || 3000

const dateFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Istanbul",
})

async function rateLimited(cls: LimitClass, userId: string): Promise<number | null> {
  for (const limiter of LIMITERS[cls]) {
    const { success, reset } = await limiter.limit(`user:${userId}`)
    if (!success) return Math.max(1, Math.ceil((reset - Date.now()) / 1000))
  }
  return null
}

async function breakerOpen(): Promise<boolean> {
  const key = `mcp:breaker:${new Date().toISOString().slice(0, 10)}`
  const n = Number((await redis.get<number>(key).catch(() => 0)) ?? 0)
  return n >= DAILY_MATCH_CAP
}

async function breakerHit(): Promise<void> {
  const key = `mcp:breaker:${new Date().toISOString().slice(0, 10)}`
  const n = await redis.incr(key).catch(() => 0)
  if (n === 1) await redis.expire(key, 2 * 86_400).catch(() => {})
  if (n === Math.floor(DAILY_MATCH_CAP * 0.8)) {
    console.warn(`[mcp] günlük eşleştirme tavanının %80'i doldu (${n}/${DAILY_MATCH_CAP})`)
  }
}

// Kayıtlı konum da anahtarda: konum değişince aynı liste yeniden fiyatlanır.
async function idemKey(userId: string, tool: string, input: unknown): Promise<string> {
  const loc = await getLocationContextForUser(userId).catch(() => null)
  const h = createHash("sha256")
    .update(`${userId}|${tool}|${JSON.stringify(input)}|${JSON.stringify(loc)}`)
    .digest("hex")
  return `mcp:idem:${h}`
}

function logCall(
  ctx: McpContext,
  tool: string,
  status: "ok" | "error",
  started: number,
  errorCode: string | null,
  costUnits: number,
) {
  const durationMs = Date.now() - started
  after(() =>
    db
      .insert(mcpCallLogs)
      .values({
        userId: ctx.svc.userId,
        grantId: ctx.access.grantId,
        clientName: ctx.access.clientName,
        tool,
        status,
        errorCode,
        costUnits,
        durationMs,
      })
      .catch((err) => logError("[mcp] call log failed", err)),
  )
}

function success(out: ToolOutput): ToolResult {
  const json = JSON.stringify(out.data)
  if (json.length > MAX_OUTPUT_CHARS) {
    console.warn(`[mcp] büyük yanıt: ${json.length} karakter`)
  }
  // structuredContent okumayan istemciler kimlikleri (fiyatlama_id, onay_kodu…) metinden alır.
  return {
    content: [
      { type: "text", text: out.text },
      { type: "text", text: json },
    ],
    structuredContent: out.data,
  }
}

export async function runTool<S extends z.ZodObject>(
  def: ToolDef<S>,
  input: z.output<S>,
  base: Omit<McpContext, "plan">,
): Promise<ToolResult> {
  const started = Date.now()
  const ctx: McpContext = { ...base, plan: null }
  const userId = ctx.svc.userId
  let reservedPeriod: string | null = null
  let cost = 0
  let inflight: string | null = null
  const present = (out: ToolOutput): ToolOutput =>
    def.present ? { ...out, data: def.present(out.data, input) } : out

  try {
    if (def.pro) {
      ctx.plan = await getUserPlan(userId)
      if (!PLAN_FEATURES[ctx.plan].mcpPriceTools) {
        throw new McpToolError(
          "pro_gerekli",
          `Fiyat karşılaştırma araçları Sepet Pro aboneliği gerektiriyor. Bu kullanıcı Free planda. Kullanıcıya bunu bilgi olarak söyle; tekrar deneme. Hesap, sepet, fiş ve sohbet yönetimi araçları bu planda kullanılabilir. Plan bilgileri: ${PLANS_URL}`,
          { gereken_plan: "pro", plan: ctx.plan, planlar_adresi: PLANS_URL },
        )
      }
    }

    let idem: string | null = null
    if (def.metered) {
      idem = await idemKey(userId, def.name, def.idemInput ? def.idemInput(input) : input)
      const cached = await redis.get<ToolOutput>(idem).catch(() => null)
      if (cached) {
        logCall(ctx, def.name, "ok", started, null, 0)
        const out = present(cached)
        return success({ ...out, data: { ...out.data, onceki_sonuc: true } })
      }
      // Süren çağrının yeniden denemesi ikinci kez ücretlenmesin.
      const lock = `${idem}:run`
      const got = await redis.set(lock, 1, { nx: true, ex: 150 }).catch(() => "OK")
      if (!got) {
        throw new McpToolError(
          "hiz_limiti",
          "Aynı istek hâlâ işleniyor. 30 saniye sonra aynı isteği tekrar gönder; sonuç hazırsa hak düşmeden döner.",
          { tekrar_deneme_saniye: 30 },
        )
      }
      inflight = lock
    }

    const wait = await rateLimited(def.limit, userId)
    if (wait !== null) {
      throw new McpToolError(
        "hiz_limiti",
        `Çok sık istek gönderildi. ${wait} saniye sonra tekrar dene.`,
        { tekrar_deneme_saniye: wait },
      )
    }

    if (def.metered) {
      if (await breakerOpen()) {
        throw new McpToolError(
          "servis_kullanilamiyor",
          "Fiyat servisi şu an yoğun. Kullanıcıya birkaç saat sonra tekrar denemesini söyle.",
        )
      }
      const res = await reserveQuota(userId, "mcpLookups")
      if (!res.ok) {
        const reset = dateFmt.format(res.resetAt)
        throw new McpToolError(
          "kota_doldu",
          `Bu ayki MCP fiyat sorgusu hakkın doldu (${res.limit}/${res.limit}). Hakkın ${reset} tarihinde yenilenir. Kullanıcıya bunu söyle; aynı isteği tekrar deneme. Plan bilgileri: ${PLANS_URL}`,
          {
            metrik: "mcp_fiyat_sorgusu",
            plan: res.plan,
            kullanilan: res.limit,
            limit: res.limit,
            yenilenme_zamani: res.resetAt.toISOString(),
            planlar_adresi: PLANS_URL,
          },
          false,
        )
      }
      reservedPeriod = res.period
      cost = 1
      // İade edilse de LLM çalışmış olabilir; tavan rezervasyonda sayılır.
      void breakerHit()
    }

    const out = await def.run(input, ctx)

    if (idem && !out.noCache) await redis.set(idem, out, { ex: IDEM_TTL_S }).catch(() => {})
    logCall(ctx, def.name, "ok", started, null, cost)
    return success(present(out))
  } catch (err) {
    const known = err instanceof McpToolError
    // İstemcinin iptal ettiği çağrı iade edilmez (bitmeden iptal ederek kota atlatılmasın).
    if (reservedPeriod && !ctx.signal.aborted && (!known || err.refund)) {
      await refundQuota(userId, "mcpLookups", reservedPeriod).catch(() => {})
      cost = 0
    }
    if (!known) logError(`[mcp] ${def.name} failed`, err)
    const toolErr = known
      ? err
      : new McpToolError(
          "servis_kullanilamiyor",
          "İşlem şu an tamamlanamadı. Kullanıcıya birazdan tekrar denemesini söyle.",
        )
    logCall(ctx, def.name, "error", started, toolErr.code, cost)
    return errorResult(toolErr)
  } finally {
    if (inflight) await redis.del(inflight).catch(() => {})
  }
}

export function registerTools(
  server: McpServer,
  tools: ToolDef[],
  base: Omit<McpContext, "plan" | "signal">,
): void {
  for (const def of tools) {
    server.registerTool(
      def.name,
      {
        title: def.title,
        description: def.description,
        inputSchema: def.input,
        annotations: { title: def.title, ...def.annotations },
      },
      (async (args: unknown, extra: { mcpReq: { signal: AbortSignal } }) =>
        runTool(def, args as never, { ...base, signal: extra.mcpReq.signal })) as never,
    )
  }
}
