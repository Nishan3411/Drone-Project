import { defineConfig } from "vitest/config";
import { fileURLToPath, URL } from "node:url";

// Unit/API tests never inherit live providers or developer secrets from .env.
process.env.NODE_ENV = "test";
process.env.DATA_MODE = "demo";
process.env.ACCOUNT_STORE = "memory";
// Supertest binds ephemeral listeners itself; this valid unused configuration
// value is never opened by the unit/API suite.
process.env.PORT = "4199";
process.env.CLIENT_URL = "http://127.0.0.1:8180";
process.env.JWT_SECRET = "unit-test-only-secret-not-for-production-123456";
process.env.RESEND_API_KEY = "";
process.env.RESEND_FROM_EMAIL = "";
process.env.EMAIL_WEBHOOK_URL = "";
process.env.EMAIL_PROVIDER = "test";
process.env.SMTP_HOST = "";
process.env.SMTP_USER = "";
process.env.SMTP_PASS = "";
process.env.SMTP_FROM = "";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["server/tests/**/*.test.ts"],
  },
});
