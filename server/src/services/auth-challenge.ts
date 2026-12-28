import { createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";
import { env } from "../config/env";
import { repositories } from "../repositories";
import { emailService } from "./email";
import { passwordResetEmail } from "./email/templates/password-reset-email";
import { verificationEmail } from "./email/templates/verification-email";

export type ChallengePurpose = "EMAIL_VERIFICATION" | "PASSWORD_RESET";

const digest = (code: string) => createHmac("sha256", env.JWT_SECRET).update(code).digest("hex");

export async function issueChallenge(
  user: { id: string; email: string; displayName?: string },
  purpose: ChallengePurpose,
): Promise<{ delivered: true; provider: string; previewUrl?: string; previewCode?: string }> {
  const recent = await repositories.auth.challengeCountSince(
    user.id,
    purpose,
    new Date(Date.now() - env.OTP_RESEND_WINDOW_SECONDS * 1000),
  );
  if (recent >= env.OTP_RESEND_LIMIT)
    throw Object.assign(new Error("Verification request limit reached. Try again later."), {
      status: 429,
      code: "OTP_RESEND_LIMIT",
    });

  const secret =
    purpose === "EMAIL_VERIFICATION"
      ? randomBytes(32).toString("base64url")
      : String(randomInt(0, 1_000_000)).padStart(6, "0");
  const challengeId = randomUUID();
  const lifetimeSeconds =
    purpose === "EMAIL_VERIFICATION" ? env.EMAIL_LINK_EXPIRY_SECONDS : env.OTP_EXPIRY_SECONDS;
  const expiresMinutes = Math.round(lifetimeSeconds / 60);
  const verificationUrl = `${env.CLIENT_URL}/verify-email?user=${encodeURIComponent(user.id)}&token=${encodeURIComponent(secret)}`;
  const content =
    purpose === "EMAIL_VERIFICATION"
      ? verificationEmail({
          displayName: user.displayName,
          verificationUrl,
          expiresMinutes,
        })
      : passwordResetEmail({ code: secret, expiresMinutes });

  await repositories.auth.createChallenge({
    id: challengeId,
    userId: user.id,
    purpose,
    secretHash: digest(secret),
    expiresAt: new Date(Date.now() + lifetimeSeconds * 1000),
  });

  try {
    const delivery = await emailService.send({
      type: purpose === "EMAIL_VERIFICATION" ? "verification" : "password-reset",
      to: user.email,
      ...content,
      idempotencyKey: `aeroguard-${purpose.toLowerCase()}-${challengeId}`,
    });
    if (!delivery.accepted) throw new Error("Provider did not accept the recipient");
    return {
      delivered: true,
      provider: delivery.provider,
      // Development without an email provider: the message has nowhere to go, so the page shows it.
      ...(env.LOCAL_EMAIL_PREVIEW && env.NODE_ENV === "development" && delivery.provider === "test"
        ? purpose === "EMAIL_VERIFICATION"
          ? { previewUrl: verificationUrl }
          : { previewCode: secret }
        : {}),
    };
  } catch (error) {
    await repositories.auth.deleteChallenge(challengeId);
    throw error;
  }
}

export const consumeChallenge = (userId: string, purpose: ChallengePurpose, code: string) =>
  repositories.auth.verifyChallenge(userId, purpose, digest(code), env.OTP_MAX_ATTEMPTS);

export const verifyEmailChallenge = (userId: string, code: string) =>
  repositories.auth.verifyEmailChallenge(userId, digest(code), env.OTP_MAX_ATTEMPTS);
