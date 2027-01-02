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
    env: {
      MQS_DEMO_MODE: "true",
      MQS_BILLING_DEMO_MODE: production ? "false" : "true",
      MQS_BILLING_ENABLED: "false",
      MQS_PUBLIC_REGISTRATION_ENABLED: "false",
      MQS_MAX_MONTHLY_SATANG: "",
      MQS_MAX_YEARLY_SATANG: "",
      MQS_MONTHLY_SATANG: "",
      MQS_YEARLY_SATANG: "",
      NEXT_PUBLIC_SUPABASE_URL: "",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
      SUPABASE_SECRET_KEY: "",
    },
    timeout: 120000,
  },
});
