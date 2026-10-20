import { defineConfig, devices } from "@playwright/test";

const apiURL = "http://127.0.0.1:4000";
const clientURL = "http://127.0.0.1:3000";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 30_000 },
  use: {
    baseURL: clientURL,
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
  webServer: [
    {
      command: "npx tsx e2e/test-server.ts",
      url: `${apiURL}/health`,
      name: "api",
      timeout: 120_000,
      reuseExistingServer: false,
      stderr: "pipe",
    },
    {
      command: "npm run dev -w client -- --hostname 127.0.0.1 --port 3000",
      url: clientURL,
      name: "client",
      timeout: 180_000,
      reuseExistingServer: false,
      stderr: "pipe",
      env: {
        API_URL: apiURL,
        NEXT_PUBLIC_GOOGLE_CLIENT_ID: "",
      },
    },
  ],
});
