// MCP istemcilerinin markası. Logolar public/client-logos/:
// <slug>.svg tek renk (currentColor), <slug>-color.svg marka renkli.
// Kaynak: LobeHub icons (MIT), Simple Icons (CC0), VS Code için Wikimedia Commons.
// Logolar markalarına aittir; yalnız bağlanan uygulamayı tanıtmak için kullanılır.

export type ClientBrand = {
  slug: string
  name: string
  /** İstemcinin bildirdiği ada göre eşleşme; sıra önemli (özelden genele). */
  match: RegExp
  /** Doğrulanmış redirect / CIMD alan adları. */
  hosts?: string[]
  /** Yerel uygulama şeması (cursor:, vscode:). */
  schemes?: string[]
  mono: boolean
  color: boolean
  /** Rıza kartı karosu, uygulama ikonu gibi. Verilmezse beyaz zemin. */
  tile?: { bg: string; fg?: string }
}

type Opts = Partial<
  Pick<ClientBrand, "hosts" | "schemes" | "mono" | "color" | "tile">
>

const b = (
  slug: string,
  name: string,
  match: RegExp,
  opts: Opts = {}
): ClientBrand => ({
  slug,
  name,
  match,
  mono: true,
  color: false,
  ...opts,
})

const DARK = (bg: string) => ({ tile: { bg } })
const SOLID = (bg: string) => ({ tile: { bg, fg: "#FFFFFF" } })

export const CLIENT_BRANDS: ClientBrand[] = [
  b("claude-code", "Claude Code", /claude ?code/i, {
    color: true,
    tile: { bg: "#D97757", fg: "#FBF3EE" },
  }),
  b("claude", "Claude", /claude/i, {
    hosts: ["claude.ai", "claude.com", "anthropic.com"],
    color: true,
    tile: { bg: "#D97757", fg: "#FBF3EE" },
  }),
  b("codex", "Codex", /\bcodex\b/i, { color: true }),
  b("chatgpt", "ChatGPT", /chatgpt|openai/i, {
    hosts: ["chatgpt.com", "openai.com"],
  }),
  b("gemini-cli", "Gemini CLI", /gemini ?cli/i, { color: true, ...DARK("#1E1E2E") }),
  b("gemini", "Gemini", /gemini/i, {
    hosts: ["gemini.google.com"],
    color: true,
  }),
  b("antigravity", "Antigravity", /antigravity/i, { color: true }),
  b("grok", "Grok", /\bgrok\b|\bxai\b/i, {
    hosts: ["grok.com", "x.ai"],
    ...DARK("#000000"),
  }),
  b("perplexity", "Perplexity", /perplexity/i, {
    hosts: ["perplexity.ai"],
    color: true,
    ...DARK("#091717"),
  }),
  b("mistral", "Le Chat", /le ?chat|mistral/i, {
    hosts: ["chat.mistral.ai", "mistral.ai"],
    color: true,
  }),
  b("github-copilot", "GitHub Copilot", /github copilot/i, {
    hosts: ["github.com"],
    ...DARK("#000000"),
  }),
  b("microsoft-copilot", "Microsoft Copilot", /copilot/i, {
    hosts: ["copilot.microsoft.com"],
    color: true,
  }),
  b("vscode", "Visual Studio Code", /visual studio code|\bvs ?code\b|vscode/i, {
    hosts: ["vscode.dev", "insiders.vscode.dev"],
    schemes: ["vscode:", "vscode-insiders:"],
    mono: false,
    color: true,
  }),
  b("cursor", "Cursor", /\bcursor\b/i, {
    schemes: ["cursor:"],
    ...DARK("#0A0A0A"),
  }),
  b("windsurf", "Windsurf", /windsurf|codeium/i, {
    schemes: ["windsurf:"],
    ...DARK("#0B100F"),
  }),
  b("opencode", "OpenCode", /open ?code/i, DARK("#0A0A0A")),
  b("zed", "Zed", /\bzed\b/i, {
    schemes: ["zed:"],
    color: true,
    ...SOLID("#084CCF"),
  }),
  b("junie", "Junie", /junie/i, { color: true }),
  b(
    "jetbrains",
    "JetBrains",
    /jetbrains|intellij|pycharm|webstorm/i,
    DARK("#000000")
  ),
  b("kiro", "Kiro", /\bkiro\b/i, { color: true, ...SOLID("#9046FF") }),
  b("trae", "Trae", /\btrae\b/i, { color: true, ...DARK("#0A0A0A") }),
  b("cline", "Cline", /\bcline\b/i, DARK("#18181B")),
  b("roo-code", "Roo Code", /roo ?code/i),
  b("kilo-code", "Kilo Code", /kilo ?code/i),
  b("amp", "Amp", /^amp\b|sourcegraph/i, { color: true }),
  b("goose", "Goose", /\bgoose\b/i, DARK("#000000")),
  b("qwen", "Qwen Code", /qwen/i, { color: true }),
  b("kimi", "Kimi", /kimi|moonshot/i, { color: true }),
  b("manus", "Manus", /\bmanus\b/i),
  b("devin", "Devin", /\bdevin\b/i, { color: true }),
  b("replit", "Replit", /replit/i, { color: true }),
  b("n8n", "n8n", /\bn8n\b/i, { color: true, ...SOLID("#EA4B71") }),
  b("raycast", "Raycast", /raycast/i, { color: true, ...SOLID("#FF6363") }),
  b("warp", "Warp", /\bwarp\b/i, { color: true, ...DARK("#0B0B0F") }),
  b("lm-studio", "LM Studio", /lm ?studio/i),
  b("open-webui", "Open WebUI", /open ?web ?ui/i),
  b("cherry-studio", "Cherry Studio", /cherry ?studio/i, { color: true }),
  b("lobe-chat", "LobeChat", /lobe ?(chat|hub)/i, { color: true }),
  b("postman", "Postman", /postman/i, { color: true, ...SOLID("#FF6C37") }),
  b("mcp", "MCP Inspector", /inspector|model context protocol|\bmcp\b/i),
]

export function isDark(hex: string): boolean {
  const n = parseInt(hex.replace("#", ""), 16)
  const [r, g, bl] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl < 140
}

export type BrandTile = {
  bg: string
  fg: { kind: "color" } | { kind: "mono"; color: string }
}

/**
 * Karo kuralı: zemin markanın ikon zemini (varsayılan beyaz). Simge rengi
 * zorlanmışsa o; değilse renkli logo varsa renkli, yoksa zemine göre siyah/beyaz.
 */
export function brandTile(brand: ClientBrand): BrandTile {
  const bg = brand.tile?.bg ?? "#FFFFFF"
  if (brand.tile?.fg) return { bg, fg: { kind: "mono", color: brand.tile.fg } }
  if (brand.color) return { bg, fg: { kind: "color" } }
  return { bg, fg: { kind: "mono", color: isDark(bg) ? "#FFFFFF" : "#000000" } }
}

/** Bağlanmış istemci (izin zaten verilmiş): adından tanı. */
export function brandForName(
  name: string | null | undefined
): ClientBrand | null {
  if (!name) return null
  return CLIENT_BRANDS.find((brand) => brand.match.test(name)) ?? null
}

export function brandBySlug(
  slug: string | null | undefined
): ClientBrand | null {
  return slug
    ? (CLIENT_BRANDS.find((brand) => brand.slug === slug) ?? null)
    : null
}

/**
 * Rıza ekranı: taklide karşı ad tek başına yetmez. Alan adı doğrulanmışsa ona,
 * yerel uygulamada (loopback ya da uygulama şeması) ada göre tanınır; bilinmeyen
 * bir web adresinden gelen istemci logo almaz.
 */
export function brandForClient(input: {
  name: string
  verifiedHost: string | null
  redirectUri: string
}): ClientBrand | null {
  if (input.verifiedHost) {
    const host = input.verifiedHost
    return CLIENT_BRANDS.find((brand) => brand.hosts?.includes(host)) ?? null
  }
  let url: URL
  try {
    url = new URL(input.redirectUri)
  } catch {
    return null
  }
  const loopback =
    url.protocol === "http:" &&
    ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
  const appScheme = url.protocol !== "https:" && url.protocol !== "http:"
  if (!loopback && !appScheme) return null
  return (
    CLIENT_BRANDS.find((brand) => brand.schemes?.includes(url.protocol)) ??
    brandForName(input.name)
  )
}

/** Bağlı uygulama: kayıtlı dönüş adreslerinin hepsi tanınmalı, ad tek başına yetmez. */
export function brandForRedirects(
  name: string,
  redirectUris: string[]
): ClientBrand | null {
  const brands = redirectUris.map((redirectUri) => {
    const url = URL.canParse(redirectUri) ? new URL(redirectUri) : null
    const verifiedHost = url?.protocol === "https:" ? url.hostname.replace(/^www\./, "") : null
    return brandForClient({ name, verifiedHost, redirectUri })
  })
  return brands.every(Boolean) ? (brands[0] ?? null) : null
}
