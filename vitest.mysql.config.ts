import { defineConfig } from "vitest/config";

// MySQL integration tests are the sole tests allowed to use the explicitly
// configured local database. External delivery providers remain disabled.
process.env.NODE_ENV = "test";
process.env.DATA_MODE = "live";
process.env.RESEND_API_KEY = "";
process.env.RESEND_FROM_EMAIL = "";
process.env.EMAIL_WEBHOOK_URL = "";
process.env.EMAIL_PROVIDER = "test";

export default defineConfig({
  test: {
    environment: "node",
    include: ["server/integration-tests/mysql-persistence.test.ts"],
    fileParallelism: false,
  },
});
