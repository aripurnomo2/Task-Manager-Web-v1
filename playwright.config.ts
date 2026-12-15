import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  outputDir: "test-results/artifacts",
  workers: 1,
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:5173" },
  webServer: {
    command: "npm run env:local && npm run dev -- --host 127.0.0.1 --port 5173 --strictPort",
    url: "http://127.0.0.1:5173",
    reuseExistingServer: true,
  },
});
