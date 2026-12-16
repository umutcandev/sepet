// Test/script süreçleri için: "server-only" Next derlemesinde alias'lanır, burada boş modül.
import { registerHooks } from "node:module"

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "server-only") return { url: "data:text/javascript,", shortCircuit: true }
    return next(specifier, context)
  },
})
