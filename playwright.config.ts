import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:8180",
    channel: "chrome",
    headless: true,
  },
  webServer: [
    {
      command: "npm run start:server",
      url: "http://127.0.0.1:4100/health/live",
      env: {
        NODE_ENV: "test",
        DATA_MODE: "demo",
        ACCOUNT_STORE: "memory",
        PORT: "4100",
        CLIENT_URL: "http://127.0.0.1:8180",
        JWT_SECRET: "e2e-test-only-secret-not-for-production-123456",
        RESEND_API_KEY: "",
        RESEND_FROM_EMAIL: "",
        EMAIL_WEBHOOK_URL: "",
        EMAIL_PROVIDER: "test",
      },
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: "npm run dev -- --host 127.0.0.1 --port 8180",
      url: "http://127.0.0.1:8180",
      env: {
        // Pinned so tests never inherit the developer's .env (e.g. a temporary demo/skip-login setup).
        VITE_DATA_MODE: "live",
        VITE_SKIP_LOGIN: "false",
        VITE_API_BASE_URL: "http://127.0.0.1:4100/api",
        VITE_SOCKET_URL: "http://127.0.0.1:4100",
      },
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
