import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { GmailEmailProvider } from "../src/services/email/providers/gmail-provider";
import { ResendEmailProvider } from "../src/services/email/providers/resend-provider";
import { TestEmailProvider, testMailbox } from "../src/services/email/providers/test-provider";

function loadConfig(overrides: Record<string, string>) {
  return spawnSync(
    process.execPath,
    ["--import", "tsx", "--eval", "import('./server/src/config/env.ts')"],
    {
      cwd: process.cwd(),
      encoding: "utf8",
      env: {
        ...process.env,
        NODE_ENV: "test",
        DATA_MODE: "demo",
        ...overrides,
      },
    },
  );
}

describe("email providers", () => {
  it("accepts a complete Gmail provider configuration", () => {
    const result = loadConfig({
      EMAIL_PROVIDER: "gmail",
      SMTP_HOST: "smtp.gmail.com",
      SMTP_PORT: "465",
      SMTP_SECURE: "true",
      SMTP_USER: "sender@example.com",
      SMTP_PASS: "test-app-password",
      SMTP_FROM: "AI Rescue Command <sender@example.com>",
    });
    expect(result.status, result.stderr).toBe(0);
    expect(
      new GmailEmailProvider({
        host: "smtp.gmail.com",
        port: 465,
        secure: true,
        user: "sender@example.com",
        pass: "test-app-password",
        from: "AI Rescue Command <sender@example.com>",
      }).name,
    ).toBe("gmail");
  });

  it("fails startup configuration when Gmail SMTP_PASS is missing", () => {
    const result = loadConfig({
      EMAIL_PROVIDER: "gmail",
      SMTP_HOST: "smtp.gmail.com",
      SMTP_USER: "sender@example.com",
      SMTP_PASS: "",
      SMTP_FROM: "AI Rescue Command <sender@example.com>",
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("GMAIL_EMAIL_PROVIDER_MISCONFIGURED Missing SMTP_PASS");
  });

  it("accepts a complete Resend provider configuration", () => {
    const result = loadConfig({
      EMAIL_PROVIDER: "resend",
      RESEND_API_KEY: "re_test_key_value",
      RESEND_FROM_EMAIL: "AI Rescue Command <accounts@example.com>",
    });
    expect(result.status, result.stderr).toBe(0);
    expect(
      new ResendEmailProvider({
        apiKey: "re_test_key_value",
        from: "AI Rescue Command <accounts@example.com>",
      }).name,
    ).toBe("resend");
  });

  it("captures messages in memory with the test provider", async () => {
    testMailbox.clear();
    const provider = new TestEmailProvider();
    await provider.send({
      type: "verification",
      to: "recipient@example.com",
      subject: "Verify account",
      text: "Open the secure link",
      idempotencyKey: "test-message-1",
    });
    expect(testMailbox.all()).toEqual([
      expect.objectContaining({ to: "recipient@example.com", subject: "Verify account" }),
    ]);
  });
});
