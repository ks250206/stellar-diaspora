import { defineConfig } from "vite-plus";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
export default defineConfig({
  base: "/stellar-diaspora/",
  plugins: [react(), tailwind()],
  test: { include: ["tests/*.test.ts"] },
  fmt: { ignorePatterns: ["dist/**", "test-results/**", "pnpm-lock.yaml", "DESIGN.md"] },
});
