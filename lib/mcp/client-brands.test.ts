import { test } from "node:test"
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import path from "node:path"

import { CLIENT_BRANDS, brandForClient, brandForName, brandForRedirects } from "./client-brands"

test("ad eşleşmesi özelden genele", () => {
  assert.equal(brandForName("Claude Code")?.slug, "claude-code")
  assert.equal(brandForName("Claude")?.slug, "claude")
  assert.equal(brandForName("Gemini CLI MCP Client")?.slug, "gemini-cli")
  assert.equal(brandForName("GitHub Copilot")?.slug, "github-copilot")
  assert.equal(brandForName("Visual Studio Code")?.slug, "vscode")
  assert.equal(brandForName("opencode")?.slug, "opencode")
  assert.equal(brandForName("Bilinmeyen Araç"), null)
})

test("doğrulanmış alan adı markayı belirler", () => {
  assert.equal(
    brandForClient({ name: "x", verifiedHost: "chatgpt.com", redirectUri: "https://chatgpt.com/cb" })?.slug,
    "chatgpt",
  )
})

test("bilinmeyen web adresi kendine Claude dese de logo almaz", () => {
  assert.equal(
    brandForClient({ name: "Claude", verifiedHost: null, redirectUri: "https://kotu.example/cb" }),
    null,
  )
})

test("yerel istemci: şemadan, yoksa addan tanınır", () => {
  assert.equal(
    brandForClient({ name: "x", verifiedHost: null, redirectUri: "cursor://anysphere.cursor-retrieval/cb" })?.slug,
    "cursor",
  )
  assert.equal(
    brandForClient({ name: "opencode", verifiedHost: null, redirectUri: "http://127.0.0.1:19876/cb" })?.slug,
    "opencode",
  )
})

test("bağlı uygulama: her dönüş adresi tanınmalı", () => {
  const slug = (name: string, uris: string[]) => brandForRedirects(name, uris)?.slug ?? null
  assert.equal(slug("Claude", ["https://claude.ai/api/mcp/auth_callback"]), "claude")
  assert.equal(slug("Claude Code", ["http://localhost:3118/callback"]), "claude-code")
  assert.equal(slug("Visual Studio Code", ["http://127.0.0.1/", "https://vscode.dev/redirect"]), "vscode")
  assert.equal(slug("Perplexity", ["https://www.perplexity.ai/cb"]), "perplexity")
  assert.equal(slug("Claude", ["https://kotu.example/cb"]), null)
  assert.equal(slug("Claude", ["http://127.0.0.1/", "https://kotu.example/cb"]), null)
  assert.equal(slug("Claude", ["https://claude.ai.kotu.example/cb"]), null)
  assert.equal(slug("Claude", []), null)
})

test("her markanın logo dosyası var", () => {
  const dir = path.join(process.cwd(), "public/client-logos")
  for (const b of CLIENT_BRANDS) {
    if (b.mono) assert.ok(existsSync(path.join(dir, `${b.slug}.svg`)), `${b.slug}.svg`)
    if (b.color) assert.ok(existsSync(path.join(dir, `${b.slug}-color.svg`)), `${b.slug}-color.svg`)
  }
})
