import { createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";
import { env } from "../config/env";
import { repositories } from "../repositories";

export type ChallengePurpose = "EMAIL_VERIFICATION" | "PASSWORD_RESET";

type ResendErrorBody = {
  message?: string;
  name?: string;
};

const digest = (code: string) => createHmac("sha256", env.JWT_SECRET).update(code).digest("hex");

export async function issueChallenge(
  user: { id: string; email: string; displayName?: string },
  purpose: ChallengePurpose,
) {
  if (env.DATA_MODE === "live" && (!env.RESEND_API_KEY || !env.RESEND_FROM_EMAIL))
    throw Object.assign(new Error("Real email delivery is not configured"), {
      status: 503,
      code: "EMAIL_NOT_CONFIGURED",
    });
  const recent = await repositories.auth.challengeCountSince(
    user.id,
    purpose,
    new Date(Date.now() - env.OTP_RESEND_WINDOW_SECONDS * 1000),
  );
  if (recent >= env.OTP_RESEND_LIMIT)
    throw Object.assign(new Error("Verification code request limit reached. Try again later."), {
      status: 429,
      code: "OTP_RESEND_LIMIT",
    });
  const secret =
    purpose === "EMAIL_VERIFICATION"
      ? randomBytes(32).toString("base64url")
      : String(randomInt(0, 1_000_000)).padStart(6, "0");
  const challengeId = randomUUID();
  await repositories.auth.createChallenge({
    id: challengeId,
    userId: user.id,
    purpose,
    secretHash: digest(secret),
    expiresAt: new Date(Date.now() + env.OTP_EXPIRY_SECONDS * 1000),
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
          from: env.RESEND_FROM_EMAIL!,
          to: [user.email],
          subject:
            purpose === "PASSWORD_RESET"
              ? "AI Rescue Command password reset"
              : "Verify your AI Rescue Command account",
          text:
            purpose === "PASSWORD_RESET"
              ? `Your AI Rescue Command password reset code is ${secret}. It expires in ${Math.round(env.OTP_EXPIRY_SECONDS / 60)} minutes.`
              : `Hello ${user.displayName ?? "there"},\n\nAn administrator has created an account for you in AI Rescue Command.\n\nVerify your email by opening this secure link:\n\n${env.CLIENT_URL}/verify-email?user=${encodeURIComponent(user.id)}&token=${encodeURIComponent(secret)}\n\nThis link expires in ${Math.round(env.OTP_EXPIRY_SECONDS / 60)} minutes and can be used only once.\n\nIf you did not expect this account, contact your administrator.\n\nAI Rescue Command`,
        }),
      });
      if (!response.ok) {
        const providerError = (await response.json().catch(() => ({}))) as ResendErrorBody;
        const providerMessage =
          providerError.message ?? "The email provider rejected this recipient.";
        const onboardingRestriction =
          env.RESEND_FROM_EMAIL?.toLowerCase().includes("onboarding@resend.dev") &&
          /only send testing emails to your own email address|verify a domain/i.test(
            providerMessage,
          );

        throw Object.assign(
          new Error(
            onboardingRestriction
              ? "Resend test mode can send only to the email address registered with your Resend account. Use that address, or verify a sender domain in Resend."
              : `Email provider rejected the message: ${providerMessage}`,
          ),
          {
            status: 503,
            code: onboardingRestriction
              ? "RESEND_TEST_RECIPIENT_RESTRICTED"
              : "EMAIL_PROVIDER_REJECTED",
          },
        );
      }
      delivered = true;
    } catch (error) {
      if (error instanceof Error && "code" in error) throw error;
      delivered = false;
    }
  } else if (env.EMAIL_WEBHOOK_URL) {
    try {
      const response = await fetch(env.EMAIL_WEBHOOK_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          from: env.RESEND_FROM_EMAIL ?? env.EMAIL_FROM,
          to: user.email,
          subject:
            purpose === "PASSWORD_RESET" ? "Aegis password reset" : "Verify your Aegis email",
          text: `Your AI Rescue Command security code is ${secret}. It expires in ${Math.round(env.OTP_EXPIRY_SECONDS / 60)} minutes.`,
        }),
      });
      delivered = response.ok;
    } catch {
      delivered = false;
    }
  }
  if (env.DATA_MODE === "live" && !delivered)
    throw Object.assign(
      new Error(
        "The email provider could not deliver the verification message. Try again shortly.",
      ),
      { status: 503, code: "EMAIL_DELIVERY_FAILED" },
    );
  return { delivered, ...(env.DATA_MODE === "demo" ? { demoCode: secret } : {}) };
}

export const consumeChallenge = (userId: string, purpose: ChallengePurpose, code: string) =>
  repositories.auth.verifyChallenge(userId, purpose, digest(code), env.OTP_MAX_ATTEMPTS);

export const verifyEmailChallenge = (userId: string, code: string) =>
  repositories.auth.verifyEmailChallenge(userId, digest(code), env.OTP_MAX_ATTEMPTS);
