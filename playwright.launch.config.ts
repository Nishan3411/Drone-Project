import { defineConfig } from "@playwright/test";

/** Checks the built site exactly as it is deployed: run `npm run build` first. */
export default defineConfig({
  testDir: "./tests/launch",
  timeout: 180_000,
  fullyParallel: true,
  workers: 4,
  use: {
    baseURL: "http://localhost:4300",
    channel: "chrome",
    headless: true,
    actionTimeout: 15_000,
  },
  webServer: {
    command: "npm start",
    url: "http://localhost:4300/health/ready",
    env: {
      PORT: "4300",
      DATA_MODE: "demo",
      ACCOUNT_STORE: "memory",
      JWT_SECRET: "launch-test-only-secret-not-for-production-123456",
      EMAIL_PROVIDER: "test",
    },
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
