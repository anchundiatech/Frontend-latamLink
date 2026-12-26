import { defineConfig } from "vitest/config"
import react from "@vitejs/plugin-react"
import path from "path"

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    globals: true,
    // Los tests que simulan tecleo rozan los 5 s por defecto y fallaban solo
    // porque la máquina estaba ocupada.
    testTimeout: 20_000,
    // El relayer (backend/) es un servicio aparte y usa el runner nativo de
    // Node, no vitest: se corre con `pnpm --dir backend test`.
    exclude: ["**/node_modules/**", "**/dist/**", "backend/**"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // Lo resuelve Next; en los tests no hay navegador que proteger.
      "server-only": path.resolve(__dirname, "./src/test/vacio.ts"),
    },
  },
})
