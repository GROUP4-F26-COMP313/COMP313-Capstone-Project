import { register } from "tsx/cjs/api";
import { defineConfig, devices } from "@playwright/test";

register();

// `npm run dev` must already be running.
const clientURL = process.env.PLAYWRIGHT_BASE_URL || "https://localhost:3000";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 30_000 },
  use: {
    baseURL: clientURL,
    ignoreHTTPSErrors: !process.env.PLAYWRIGHT_BASE_URL || process.env.PLAYWRIGHT_IGNORE_HTTPS_ERRORS === "1",
    navigationTimeout: 45_000,
    actionTimeout: 15_000,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
