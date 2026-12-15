import { test } from "node:test"
import assert from "node:assert/strict"
import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"

// Servisler userId'yi argüman olarak alır: "use server" modülünde olsalar herkese
// açık uç olurlardı. Kimliği çağıran doğrular (web action, MCP token).

const ROOT = process.cwd()
const SERVICES = path.join(ROOT, "lib/services")

// ctx almayan, kimliği çağırandan gelen userId ile çalışan ya da saf fonksiyonlar.
const NO_CTX = new Set(["getLocationContextForUser"])

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(ts|tsx)$/.test(name)) out.push(full)
  }
  return out
}

const serviceFiles = readdirSync(SERVICES)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
  .map((f) => ({ file: f, src: readFileSync(path.join(SERVICES, f), "utf8") }))

test("servis modülleri bulunur", () => {
  assert.ok(serviceFiles.length >= 8)
})

test("hiçbir servis modülü 'use server' değildir ve server-only import eder", () => {
  for (const { file, src } of serviceFiles) {
    assert.ok(!/^["']use server["']/m.test(src), `${file}: "use server"`)
    assert.ok(/^import "server-only"/m.test(src), `${file}: server-only eksik`)
  }
})

test("dışa açık async servisler ilk argüman olarak ctx alır", () => {
  const offenders: string[] = []
  for (const { file, src } of serviceFiles) {
    for (const m of src.matchAll(/export async function (\w+)\s*\(\s*([^)]*)/g)) {
      if (NO_CTX.has(m[1])) continue
      if (!/^ctx: ServiceCtx\b/.test(m[2].trim())) offenders.push(`${file}#${m[1]}`)
    }
  }
  assert.deepEqual(offenders, [])
})

test("client bileşenleri servisleri import etmez", () => {
  const offenders = ["app", "components", "lib"]
    .flatMap((d) => walk(path.join(ROOT, d)))
    .filter((f) => {
      const src = readFileSync(f, "utf8")
      return /^["']use client["']/m.test(src) && /from ["']@\/lib\/services\//.test(src)
    })
    .map((f) => path.relative(ROOT, f))
  assert.deepEqual(offenders, [])
})
