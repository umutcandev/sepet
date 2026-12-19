import { test } from "node:test"
import assert from "node:assert/strict"

process.env.UPSTASH_REDIS_REST_URL ??= "https://example.upstash.io"
process.env.UPSTASH_REDIS_REST_TOKEN ??= "test"

const base = { minVersionCode: 3, latestVersionCode: 5, maintenance: false, message: null }

test("app config: Upstash değeri env'i ezer, bozuk alan yok sayılır", async () => {
  const { mergeConfig } = await import("./app-config")
  assert.deepEqual(mergeConfig(base, null), base)
  assert.deepEqual(mergeConfig(base, { maintenance: true, message: "Bakım" }), {
    ...base,
    maintenance: true,
    message: "Bakım",
  })
  assert.equal(mergeConfig(base, { minVersionCode: 7 }).latestVersionCode, 7, "latest, min'in altında kalmaz")
  assert.equal(mergeConfig(base, { minVersionCode: "9" }).minVersionCode, 3)
  assert.equal(mergeConfig({ ...base, message: "x" }, { message: null }).message, null)
})
