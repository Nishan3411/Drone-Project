import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  use: {
    baseURL: "http://127.0.0.1:8080",
    channel: "chrome",
    headless: true,
  },
  webServer: [
    {
      command: "npm run start:server",
      url: "http://127.0.0.1:4000/health/live",
      reuseExistingServer: true,
      timeout: 30_000,
    },
    {
      command: "npm run dev -- --host 127.0.0.1",
      url: "http://127.0.0.1:8080",
      reuseExistingServer: true,
      timeout: 30_000,
    },
  ],
});
