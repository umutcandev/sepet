import { NextResponse } from "next/server"
import { getActor } from "@/lib/auth/actor"
import {
  RECENT_SEARCH_LIMIT,
  addRecentSearches,
  listRecentSearches,
  removeRecentSearch,
} from "@/lib/recent-searches"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const NO_STORE = { "Cache-Control": "private, no-store" }

async function userId(request: Request) {
  return (await getActor(request))?.userId ?? null
}

export async function GET(request: Request) {
  const id = await userId(request)
  if (!id) return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  return NextResponse.json({ items: await listRecentSearches(id) }, { headers: NO_STORE })
}

// Tarayıcıda kalan eski aramaları hesaba taşımak için toplu ekleme.
export async function POST(request: Request) {
  const id = await userId(request)
  if (!id) return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  const body: unknown = await request.json().catch(() => null)
  const queries =
    body && typeof body === "object" && Array.isArray((body as { queries?: unknown }).queries)
      ? (body as { queries: unknown[] }).queries
          .filter((q): q is string => typeof q === "string")
          .slice(0, RECENT_SEARCH_LIMIT)
      : []
  await addRecentSearches(id, queries)
  return NextResponse.json({ items: await listRecentSearches(id) }, { headers: NO_STORE })
}

// Yalnız tek arama silinir; boş `q` hiçbir şeyi silmez.
export async function DELETE(request: Request) {
  const id = await userId(request)
  if (!id) return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  const q = new URL(request.url).searchParams.get("q")?.trim()
  if (!q) return NextResponse.json({ error: "missing_query" }, { status: 400 })
  await removeRecentSearch(id, q)
  return new NextResponse(null, { status: 204 })
}
