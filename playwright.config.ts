import { defineConfig, devices } from "@playwright/test";

const PORT = 8788;

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  expect: { timeout: 6_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "off",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "android", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, grep: /@desktop/ },
  ],
  webServer: {
    // Production build + the real Worker in workerd, with local D1 and the AI stub.
    command: [
      "node scripts/e2e-config.mjs",
      "rm -rf e2e/.state",
      "npx wrangler d1 migrations apply flicktask-db --local -c .wrangler.e2e.json --persist-to e2e/.state",
      `npx wrangler dev -c .wrangler.e2e.json --port ${PORT} --persist-to e2e/.state --show-interactive-dev-session=false`,
    ].join(" && "),
    url: `http://localhost:${PORT}/api/config`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
