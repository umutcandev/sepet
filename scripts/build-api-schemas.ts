// Çıktı docs/android/api/schemas/ altında; şema değişince PR'da fark görünür.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { z } from "zod"

import { API_SCHEMAS } from "../lib/api/v1/schemas"

const dir = join(process.cwd(), "docs", "android", "api", "schemas")
mkdirSync(dir, { recursive: true })
for (const f of readdirSync(dir)) if (f.endsWith(".json")) rmSync(join(dir, f))

for (const [name, schema] of Object.entries(API_SCHEMAS)) {
  const json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" })
  writeFileSync(join(dir, `${name}.json`), JSON.stringify(json, null, 2) + "\n")
}
console.log(`${Object.keys(API_SCHEMAS).length} şema → ${dir}`)
