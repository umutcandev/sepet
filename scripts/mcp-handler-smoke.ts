// mcp-handler + SDK ile araç kaydını DB'siz dener: eski (initialize) ve yeni (2026-07-28) el sıkışma.
import { createMcpHandler } from "mcp-handler"

const { buildServer, INSTRUCTIONS, SERVER_INFO } = await import("../lib/mcp/server")

const access = {
  userId: "u1",
  grantId: "00000000-0000-0000-0000-000000000000",
  clientId: "c1",
  clientName: "Claude",
  scopes: (process.argv[2] ?? "prices account.read data.read data.write account.write").split(" ") as never,
  expiresAt: Math.floor(Date.now() / 1000) + 3600,
  resource: "https://mcp.trysepet.com/mcp",
  sessionId: null,
}

const handler = createMcpHandler((server) => buildServer(server, access), {
  serverInfo: SERVER_INFO,
  instructions: INSTRUCTIONS,
  capabilities: { tools: {}, prompts: {} },
})

async function rpc(body: unknown, headers: Record<string, string> = {}) {
  const res = await handler(
    new Request("http://localhost/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  )
  const text = await res.text()
  const json = text.startsWith("{") ? JSON.parse(text) : JSON.parse(text.split("\n").find((l) => l.startsWith("data:"))!.slice(5))
  return { status: res.status, json }
}

const init = await rpc({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "1" } },
})
const list = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }, { "mcp-protocol-version": "2025-06-18" })
const prompts = await rpc({ jsonrpc: "2.0", id: 3, method: "prompts/list", params: {} }, { "mcp-protocol-version": "2025-06-18" })
const bad = await rpc(
  { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "konum_ayarla", arguments: { adres: "x" } } },
  { "mcp-protocol-version": "2025-06-18" },
)
process.stdout.write(
  JSON.stringify({
    init: { status: init.status, version: init.json.result?.protocolVersion, instructions: Boolean(init.json.result?.instructions) },
    tools: list.json.result?.tools?.map((t: { name: string; annotations?: object; inputSchema?: object }) => ({ name: t.name, ann: t.annotations })),
    sample: list.json.result?.tools?.find((t: { name: string }) => t.name === "liste_fiyatla"),
    prompts: prompts.json.result?.prompts?.map((p: { name: string }) => p.name),
    invalid: bad.json,
  }),
)
