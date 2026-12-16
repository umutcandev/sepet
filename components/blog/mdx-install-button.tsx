import * as React from "react"

import { ClientLogo } from "@/components/mcp/client-logo"
import { Button } from "@/components/ui/button"

// Uygulamaya tek tıkla MCP sunucusu ekleyen derin bağlantı düğmesi:
//   <InstallButton client="vscode" href="vscode:mcp/install?…">VS Code'a ekle</InstallButton>
// MdxLink yalnız http(s) geçirir; burada yalnız bilinen uygulama şemaları açık.
const SCHEMES = /^(vscode:|vscode-insiders:|cursor:)/i

export function InstallButton({
  client,
  href,
  children,
}: {
  client: string
  href: string
  children: React.ReactNode
}) {
  if (!SCHEMES.test(href)) return null
  return (
    <span className="not-prose my-4 block">
      <Button asChild variant="outline" size="lg">
        <a href={href}>
          <ClientLogo slug={client} className="size-4" />
          {children}
        </a>
      </Button>
    </span>
  )
}
