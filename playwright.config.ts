import { loadEnvConfig } from "@next/env";
import { defineConfig, devices } from "@playwright/test";

loadEnvConfig(process.cwd());

const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;

/**
 * E2E tests run the real app against the TEST database (gym_saas_test), reset and seeded
 * by tests/e2e/global-setup.ts. Your dev database is never touched.
 */
export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next dev --port ${PORT}`,
    url: `${baseURL}/login`,
    reuseExistingServer: false,
    stdout: "ignore",
    stderr: "pipe",
    timeout: 180_000,
    env: {
      APP_URL: baseURL,
      NEXT_DIST_DIR: ".next-e2e",
      // The whole suite signs in from 127.0.0.1; per-email limits stay at their real values.
      RATE_LIMIT_LOGIN_PER_IP: "1000",
      RATE_LIMIT_SIGNUP_PER_IP: "100",
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
      MIGRATION_DATABASE_URL: process.env.TEST_MIGRATION_DATABASE_URL ?? "",
      // Never the real LiveKit server: join tokens are issued, but nothing connects.
      LIVEKIT_URL: "wss://livekit.test",
      LIVEKIT_API_KEY: "APItestkey",
      LIVEKIT_API_SECRET: "test-secret-for-live-sessions-0001",
      // Never the real Meta app: no test talks to Meta; unsigned webhooks are refused.
      META_APP_ID: "1000000000001",
      META_APP_SECRET: "test-meta-app-secret-000000000001",
      META_LOGIN_CONFIG_ID: "2000000000002",
      META_WA_CONFIG_ID: "3000000000003",
      META_WEBHOOK_VERIFY_TOKEN: "test-meta-verify-token-0001",
    },
  },
});
