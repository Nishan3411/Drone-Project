import { createHmac, randomInt, randomUUID } from "node:crypto";
import { env } from "../config/env";
import { repositories } from "../repositories";

export type ChallengePurpose = "EMAIL_VERIFICATION" | "PASSWORD_RESET";

const digest = (code: string) => createHmac("sha256", env.JWT_SECRET).update(code).digest("hex");

export async function issueChallenge(
  user: { id: string; email: string },
  purpose: ChallengePurpose,
) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await repositories.auth.createChallenge({
    id: randomUUID(),
    userId: user.id,
    purpose,
    secretHash: digest(code),
    expiresAt: new Date(Date.now() + env.AUTH_CODE_TTL_SECONDS * 1000),
  });
  let delivered = false;
  if (env.RESEND_API_KEY) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${env.RESEND_API_KEY}`,
          "content-type": "application/json",
          "user-agent": "AegisDrone/1.0",
          "idempotency-key": `aegis-${purpose.toLowerCase()}-${user.id}-${Date.now()}`,
        },
        body: JSON.stringify({
          from: env.EMAIL_FROM,
          to: [user.email],
          subject:
            purpose === "PASSWORD_RESET" ? "Aegis password reset" : "Verify your Aegis account",
          text: `Your Aegis security code is ${code}. It expires in ${Math.round(env.AUTH_CODE_TTL_SECONDS / 60)} minutes.`,
        }),
      });
      delivered = response.ok;
    } catch {
      delivered = false;
    }
  } else if (env.EMAIL_WEBHOOK_URL) {
    try {
      const response = await fetch(env.EMAIL_WEBHOOK_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          from: env.EMAIL_FROM,
          to: user.email,
          subject:
            purpose === "PASSWORD_RESET" ? "Aegis password reset" : "Verify your Aegis email",
          text: `Your Aegis security code is ${code}. It expires in ${Math.round(env.AUTH_CODE_TTL_SECONDS / 60)} minutes.`,
        }),
      });
      delivered = response.ok;
    } catch {
      delivered = false;
    }
  }
  return { delivered, ...(env.DATA_MODE === "demo" ? { demoCode: code } : {}) };
}

export const consumeChallenge = (userId: string, purpose: ChallengePurpose, code: string) =>
  repositories.auth.consumeChallenge(userId, purpose, digest(code));
