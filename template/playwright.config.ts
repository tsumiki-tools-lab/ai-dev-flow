import { defineConfig, devices } from "@playwright/test";

// 自動実行（CI）は Cloudflare と同じ実行環境（先に build:cf が必要）、手元は next start。
const isCi = Boolean(process.env.CI);
const localBaseUrl = isCi ? "http://localhost:8787" : "http://localhost:3000";

export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: isCi,
  retries: 0,
  reporter: isCi ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: localBaseUrl,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: isCi ? "npm run preview:cf" : "npm run build && npm run start",
    url: localBaseUrl,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
