import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/acceptance",
  timeout: 240_000,
  workers: 1,
  fullyParallel: false,
  use: {
    baseURL: "http://127.0.0.1:8280",
    channel: "chrome",
    headless: true,
    // A renamed button should fail quickly, not hang until the test times out.
    actionTimeout: 15_000,
    permissions: ["geolocation"],
    geolocation: { latitude: 22.2954808, longitude: 73.3604398 },
  },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 8280",
    url: "http://127.0.0.1:8280",
    env: {
      VITE_DATA_MODE: "simulator",
      VITE_SKIP_LOGIN: "false",
      VITE_API_BASE_URL: "http://127.0.0.1:4200/api",
      VITE_SOCKET_URL: "http://127.0.0.1:4200",
      VITE_AI_DEBUG: "true",
    },
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
