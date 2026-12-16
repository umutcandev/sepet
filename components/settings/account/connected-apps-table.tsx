"use client"

import * as React from "react"
import { RiMoreLine } from "@remixicon/react"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import type { ConnectedAppRow } from "@/lib/actions/connected-apps"
import { ClientBrandTile } from "@/components/mcp/client-logo"
import { brandForName } from "@/lib/mcp/client-brands"

const dtFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
})


/** MCP istemcilerine verilen izinler; aktif oturumlar tablosuyla aynı dil. */
export function ConnectedAppsTable({
  rows,
  busyId,
  onRemove,
}: {
  rows: ConnectedAppRow[] | null
  busyId: string | null
  onRemove: (row: ConnectedAppRow) => void
}) {
  if (!rows) return <AppsSkeleton />
  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Henüz bağlı uygulama yok. Yukarıdaki adresi bir uygulamaya eklediğinde
        burada görünür.
      </p>
    )
  }

  return (
    <AppsFrame>
      <TableBody>
        {rows.map((r) => (
          <TableRow
            key={r.id}
            className="group table-zebra hover:bg-transparent"
          >
            <TableCell className="whitespace-normal">
              <span className="flex items-center gap-2.5">
                <ClientBrandTile
                  slug={brandForName(r.clientName)?.slug ?? null}
                  className="size-8 shrink-0"
                />
                <span className="flex flex-col">
                  <span className="font-medium">{r.clientName}</span>
                  <span className="text-xs text-muted-foreground">
                    {dtFmt.format(new Date(r.createdAt))} tarihinde bağlandı
                  </span>
                </span>
              </span>
            </TableCell>
            <TableCell className="text-muted-foreground">
              {r.lastUsedAt
                ? dtFmt.format(new Date(r.lastUsedAt))
                : "Henüz yok"}
            </TableCell>
            <TableCell className="text-muted-foreground">
              {r.monthlyLookups}
            </TableCell>
            <TableCell className="text-right">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`${r.clientName} eylemleri`}
                    disabled={busyId === r.id}
                    hitArea
                    className="sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 sm:aria-expanded:opacity-100"
                  >
                    <RiMoreLine />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-40">
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={(e) => {
                      e.preventDefault()
                      onRemove(r)
                    }}
                  >
                    Bağlantıyı kaldır
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </AppsFrame>
  )
}

function AppsFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="cn-scrollbar-thin-table overflow-hidden rounded-lg smooth-shadow-ring-xs">
      <Table className="[&_td]:px-1.5 [&_th]:px-1.5 [&_td:first-child]:pl-3 [&_th:first-child]:pl-3 [&_td:last-child]:pr-3 [&_th:last-child]:pr-3">
        <TableHeader>
          <TableRow className="table-head-fill text-xs hover:bg-transparent [&_th]:h-7 [&_th]:font-medium [&_th]:text-muted-foreground">
            <TableHead>Uygulama</TableHead>
            <TableHead>Son kullanım</TableHead>
            <TableHead>Kullanılan hak</TableHead>
            <TableHead className="w-10" />
          </TableRow>
        </TableHeader>
        {children}
      </Table>
    </div>
  )
}

function AppsSkeleton() {
  return (
    <AppsFrame>
      <TableBody>
        {[0, 1].map((r) => (
          <TableRow key={r} className="table-zebra hover:bg-transparent">
            <TableCell>
              <span className="flex items-center gap-2.5">
                <Skeleton className="size-8 shrink-0 rounded-lg" />
                <span className="flex flex-col">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="mt-1 h-3 w-32" />
                </span>
              </span>
            </TableCell>
            <TableCell>
              <Skeleton className="h-4 w-14" />
            </TableCell>
            <TableCell>
              <Skeleton className="h-4 w-6" />
            </TableCell>
            <TableCell>
              <Skeleton className="ml-auto size-6" />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </AppsFrame>
  )
}
