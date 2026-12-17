import { env } from "../../config/env";
import { GmailEmailProvider } from "./providers/gmail-provider";
import { ResendEmailProvider } from "./providers/resend-provider";
import { TestEmailProvider } from "./providers/test-provider";
import type { EmailMessage, EmailProvider } from "./types";

function createProvider(): EmailProvider {
  switch (env.EMAIL_PROVIDER) {
    case "gmail":
      return new GmailEmailProvider({
        host: env.SMTP_HOST!,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE,
        user: env.SMTP_USER!,
        pass: env.SMTP_PASS!,
        from: env.SMTP_FROM!,
      });
    case "resend":
      return new ResendEmailProvider({ apiKey: env.RESEND_API_KEY!, from: env.RESEND_FROM_EMAIL! });
    case "test":
      return new TestEmailProvider();
  }
}

const provider = createProvider();

export const emailService = {
  providerName: provider.name,
  send: (message: EmailMessage) => provider.send(message),
};

export type { EmailMessage, EmailProvider } from "./types";
export { EmailDeliveryError } from "./types";
export { testMailbox } from "./providers/test-provider";
