import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import path from "node:path"

// Çok istemci/çok model uyumluluğu (plan §2.2): Claude, ChatGPT, Gemini CLI ve
// Cursor'ın şema kısıtları. Araç adı değişirse snapshot kırılır: adlar yalnız eklenir.

type Tool = {
  name: string
  title: string
  description: string
  scope: string
  pro: boolean
  metered: boolean
  annotations: Record<string, boolean>
  inputSchema: Record<string, unknown>
}

const out = execFileSync(
  process.execPath,
  ["--import", "./scripts/server-only-stub.mjs", "--import", "tsx", path.join("scripts", "mcp-tools-list.ts")],
  {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DATABASE_URL: process.env.DATABASE_URL ?? "postgres://u:p@localhost/db",
      UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL ?? "https://example.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN ?? "test",
      AUTH_SECRET: process.env.AUTH_SECRET ?? "test-secret",
    },
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  },
)
const { tools, instructions } = JSON.parse(out) as { tools: Tool[]; instructions: string }

// Yayınlanmış adlar; yenisi eklenebilir, hiçbiri silinemez ya da değiştirilemez.
const PUBLISHED = [
  "urun_ara",
  "urun_getir",
  "liste_fiyatla",
  "kalem_alternatifleri",
  "kalem_urununu_degistir",
  "fis_karsilastir",
  "konum_getir",
  "yakindaki_marketler",
  "konum_ayarla",
  "hesap_ozeti",
  "profil_adi_guncelle",
  "hesap_baglantisi",
  "oturumlari_listele",
  "oturum_kapat",
  "bagli_uygulamalari_listele",
  "bagli_uygulamayi_kaldir",
  "sohbetleri_listele",
  "sohbet_getir",
  "sohbet_guncelle",
  "sohbetleri_sil",
  "sepetleri_listele",
  "sepet_getir",
  "sepet_kaydet",
  "sepetleri_sil",
  "fisleri_listele",
  "fis_getir",
  "fis_kaydet",
  "fisleri_sil",
  "paylasimlari_listele",
  "paylasim_olustur",
  "paylasimi_kaldir",
]

function walk(node: unknown, visit: (key: string, value: unknown) => void) {
  if (Array.isArray(node)) node.forEach((n) => walk(n, visit))
  else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      visit(k, v)
      walk(v, visit)
    }
  }
}

test("yayınlanmış araç adlarının hepsi duruyor", () => {
  const names = new Set(tools.map((t) => t.name))
  assert.deepEqual(PUBLISHED.filter((n) => !names.has(n)), [])
  assert.equal(names.size, tools.length, "yinelenen araç adı")
})

test("adlar ASCII snake_case ve en fazla 64 karakter", () => {
  for (const t of tools) assert.match(t.name, /^[a-z0-9_]{1,64}$/, t.name)
})

test("her araçta title ve dört annotation açıkça var", () => {
  for (const t of tools) {
    assert.ok(t.title.trim(), `${t.name}: title`)
    for (const k of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"]) {
      assert.equal(typeof t.annotations[k], "boolean", `${t.name}: ${k}`)
    }
    if (t.annotations.readOnlyHint) assert.equal(t.annotations.destructiveHint, false, t.name)
  }
})

test("girdi şeması kökte düz object, additionalProperties false", () => {
  for (const t of tools) {
    const s = t.inputSchema
    assert.equal(s.type, "object", t.name)
    assert.equal(s.additionalProperties, false, t.name)
    for (const k of ["anyOf", "oneOf", "allOf"]) assert.ok(!(k in s), `${t.name}: kökte ${k}`)
  }
})

test("şemalarda $ref / $defs / oneOf yok; alan adları ASCII", () => {
  for (const t of tools) {
    walk(t.inputSchema, (key, value) => {
      assert.ok(!["$ref", "$defs", "definitions", "oneOf", "allOf"].includes(key), `${t.name}: ${key}`)
      if (key === "properties" && value && typeof value === "object") {
        for (const prop of Object.keys(value)) {
          assert.match(prop, /^[a-z0-9_]+$/, `${t.name}.${prop}`)
        }
      }
    })
  }
})

test("açıklamalar kısa ve tanıtım içermiyor", () => {
  for (const t of tools) {
    assert.ok(t.description.length >= 20 && t.description.length <= 1500, t.name)
    assert.doesNotMatch(t.description, /hemen yükselt|kaçırma|indirim fırsatı|şimdi satın al/i, t.name)
  }
})

test("Pro ve kotalı araçlar planla tutarlı", () => {
  for (const t of tools) {
    if (t.metered) assert.ok(t.pro, `${t.name}: kotalı ama Pro değil`)
    if (t.pro) {
      assert.equal(t.scope, "prices", t.name)
      assert.match(t.description, /Sepet Pro/, `${t.name}: Pro notu`)
    }
  }
  assert.deepEqual(
    tools.filter((t) => t.metered).map((t) => t.name).sort(),
    ["fis_karsilastir", "liste_fiyatla"],
  )
})

test("yalnız prices kapsamı ~10 araçtan az görür (Cursor/VS Code sınırları)", () => {
  assert.ok(tools.filter((t) => t.scope === "prices").length <= 10)
  assert.ok(tools.length <= 40)
})

test("sunucu talimatı Türkçe iş akışını taşır", () => {
  assert.match(instructions, /konum_ayarla/)
  assert.match(instructions, /kota_doldu/)
})

// Gerçek SDK + mcp-handler: eski el sıkışma, kapsam filtresi, doğrulama hatası.
function smoke(scopes: string) {
  const raw = execFileSync(
    process.execPath,
    [
      "--import",
      "./scripts/server-only-stub.mjs",
      "--import",
      "tsx",
      path.join("scripts", "mcp-handler-smoke.ts"),
      scopes,
    ],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DATABASE_URL: process.env.DATABASE_URL ?? "postgres://u:p@localhost/db",
        UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL ?? "https://example.upstash.io",
        UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN ?? "test",
        AUTH_SECRET: process.env.AUTH_SECRET ?? "test-secret",
      },
      encoding: "utf8",
    },
  )
  return JSON.parse(raw) as {
    init: { status: number; instructions: boolean }
    tools: Array<{ name: string }>
    prompts: string[]
    invalid: { result?: { isError?: boolean } }
  }
}

test("SDK üzerinden tools/list, prompts ve doğrulama hatası", () => {
  const all = smoke("prices account.read data.read data.write account.write")
  assert.equal(all.init.status, 200)
  assert.ok(all.init.instructions)
  assert.equal(all.tools.length, tools.length)
  assert.deepEqual(all.prompts.sort(), ["adres_guncelle", "fis_analizi", "haftalik_liste", "yemekten_liste"])
  assert.equal(all.invalid.result?.isError, true)
})

test("yalnız prices kapsamında yazma araçları listelenmez", () => {
  const prices = smoke("prices")
  const names = prices.tools.map((t) => t.name)
  assert.ok(names.includes("liste_fiyatla"))
  assert.ok(!names.includes("sohbetleri_sil"))
  assert.ok(!names.includes("konum_ayarla"))
  assert.ok(names.length <= 10)
})
