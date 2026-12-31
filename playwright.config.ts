import { defineConfig, devices } from "@playwright/test";
const production = process.env.MQS_TEST_BUILD === "true";
const baseURL = production ? "http://127.0.0.1:3100" : "http://127.0.0.1:3000";
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
      },
    },
    {
      name: "mobile",
      use: {
        ...devices["iPhone 13"],
        defaultBrowserType: "chromium",
        channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
      },
    },
  ],
  webServer: {
    command: production
      ? "node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3100"
      : "node node_modules/next/dist/bin/next dev --hostname 127.0.0.1",
    url: baseURL + "/demo",
    reuseExistingServer: !process.env.CI,
    env: { MQS_DEMO_MODE: "true" },
    timeout: 120000,
  },
});
