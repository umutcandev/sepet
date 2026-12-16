// MCP araç listesini JSON olarak basar (şema testi ve doküman sayfası için).
// Çalıştırma: node --import ./scripts/server-only-stub.mjs --import tsx scripts/mcp-tools-list.ts
import { z } from "zod"

const { ALL_TOOLS, INSTRUCTIONS } = await import("../lib/mcp/server")

const tools = ALL_TOOLS.map((t) => ({
  name: t.name,
  title: t.title,
  description: t.description,
  scope: t.scope,
  pro: Boolean(t.pro),
  metered: Boolean(t.metered),
  annotations: t.annotations,
  inputSchema: z.toJSONSchema(t.input, { io: "input" }),
}))

process.stdout.write(JSON.stringify({ instructions: INSTRUCTIONS, tools }))
