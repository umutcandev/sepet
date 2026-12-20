import "server-only"

import { redis } from "@/lib/redis"

// Upstash'teki `app:config` env'i ezer: sürüm zorunluluğu ya da bakım modu deploy beklemeden değişir.

export type AppConfig = {
  minVersionCode: number
  latestVersionCode: number
  maintenance: boolean
  message: string | null
}

const KEY = "app:config"

function intEnv(name: string, fallback: number): number {
  const n = Number.parseInt(process.env[name] ?? "", 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

function fromEnv(): AppConfig {
  const min = intEnv("APP_MIN_VERSION_CODE", 1)
  return {
    minVersionCode: min,
    latestVersionCode: Math.max(min, intEnv("APP_LATEST_VERSION_CODE", min)),
    maintenance: process.env.APP_MAINTENANCE === "1" || process.env.APP_MAINTENANCE === "true",
    message: process.env.APP_MESSAGE?.trim() || null,
  }
}

export function mergeConfig(base: AppConfig, override: unknown): AppConfig {
  if (!override || typeof override !== "object") return base
  const o = override as Partial<Record<keyof AppConfig, unknown>>
  const int = (v: unknown, d: number) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : d)
  const min = int(o.minVersionCode, base.minVersionCode)
  return {
    minVersionCode: min,
    latestVersionCode: Math.max(min, int(o.latestVersionCode, base.latestVersionCode)),
    maintenance: typeof o.maintenance === "boolean" ? o.maintenance : base.maintenance,
    message: typeof o.message === "string" ? o.message.slice(0, 500) : o.message === null ? null : base.message,
  }
}

// Kimliksiz uç: sorgu dizesiyle CDN'i atlatan istekler her seferinde Redis'e gitmesin.
const MEMO_MS = 30_000
let memo: { at: number; value: AppConfig } | null = null

export async function getAppConfig(): Promise<AppConfig> {
  if (memo && Date.now() - memo.at < MEMO_MS) return memo.value
  const override = await redis.get<unknown>(KEY).catch(() => null)
  const value = mergeConfig(fromEnv(), override)
  memo = { at: Date.now(), value }
  return value
}
