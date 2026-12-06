import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/browser",
  use: {
    baseURL: "http://127.0.0.1:4173/stellar-diaspora/",
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  webServer: {
    command: "pnpm exec vp preview --host 127.0.0.1 --port 4173 --strictPort --bypass-lock",
    url: "http://127.0.0.1:4173/stellar-diaspora/",
    reuseExistingServer: !process.env.CI,
  },
});
