import { RiInformationLine } from "@remixicon/react"

import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  MCP_CATALOG_DAILY_LIMIT,
  PLAN_FEATURES,
  planLimit,
  type Plan,
} from "@/lib/usage/limits"

function monthly(plan: Plan): string {
  const v = planLimit(plan, "mcpLookups")
  return v === null ? "Sınırsız" : v === 0 ? "Yok" : `Ayda ${v}`
}

const daily = (plan: Plan) =>
  PLAN_FEATURES[plan].mcpPriceTools ? `Günde ${MCP_CATALOG_DAILY_LIMIT}` : "Yok"

const ROWS: { label: string; free: string; pro: string }[] = [
  { label: "Ürün arama", free: daily("free"), pro: daily("pro") },
  { label: "Liste fiyatlama ve fiş karşılaştırma", free: monthly("free"), pro: monthly("pro") },
  { label: "Sepet, fiş ve sohbet yönetimi", free: "Var", pro: "Var" },
  { label: "Konum ve yakındaki marketler", free: "Var", pro: "Var" },
]

/** Tablonun dipnotu: başlığın yanında tıklanır bilgi balonu. */
export function McpPlansInfo() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-2xs" hitArea aria-label="Haklar hakkında bilgi">
          <RiInformationLine />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-64 p-3">
        <PopoverDescription className="text-xs leading-relaxed text-muted-foreground">
          Ürün detayı ve alternatifler de günlük arama hakkından düşer. Listede
          ürün değiştirmek hak harcamaz. Aylık hak abonelik yenileme gününde
          sıfırlanır, asistan mesajlarından ayrıdır.
        </PopoverDescription>
      </PopoverContent>
    </Popover>
  )
}

/** MCP araçlarının plana göre dağılımı; bağlı uygulamalar tablosuyla aynı çerçeve. */
export function McpPlansTable() {
  return (
    <div className="overflow-hidden rounded-lg smooth-shadow-ring-xs">
      <Table className="[&_td]:px-3 [&_th]:px-3">
        <TableHeader>
          <TableRow className="table-head-fill text-xs hover:bg-transparent [&_th]:h-7 [&_th]:font-medium [&_th]:text-muted-foreground">
            <TableHead>Özellik</TableHead>
            <TableHead>Free</TableHead>
            <TableHead>Pro</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {ROWS.map((r) => (
            <TableRow key={r.label} className="table-zebra hover:bg-transparent">
              <TableCell className="whitespace-normal">{r.label}</TableCell>
              <TableCell className="text-muted-foreground">{r.free}</TableCell>
              <TableCell className="text-muted-foreground">{r.pro}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
