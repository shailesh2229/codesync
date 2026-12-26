import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against the local dev servers:
 *   npm run db && npm run dev:api && npm run dev:web
 * Override with WEB_URL / API_URL.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.WEB_URL ?? "http://localhost:3200",
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
  },
});
