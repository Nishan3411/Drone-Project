import nodemailer, { type Transporter } from "nodemailer";
import type { EmailMessage, EmailProvider } from "../types";
import { EmailDeliveryError } from "../types";

export class GmailEmailProvider implements EmailProvider {
  readonly name = "gmail" as const;
  private readonly transport: Transporter;
  private verification: Promise<void> | undefined;

  constructor(config: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    pass: string;
    from: string;
  }) {
    this.from = config.from;
    this.transport = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: { user: config.user, pass: config.pass },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }

  private readonly from: string;

  private verifyOnce() {
    this.verification ??= this.transport.verify().then(() => undefined);
    return this.verification;
  }

  async send(message: EmailMessage) {
    try {
      await this.verifyOnce();
      const result = await this.transport.sendMail({
        from: this.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
      return {
        accepted: (result.accepted?.length ?? 0) > 0,
        provider: this.name,
        messageId: result.messageId,
      };
    } catch (error) {
      this.verification = undefined;
      const cause = error instanceof Error ? error.message : "SMTP request failed";
      throw new EmailDeliveryError(
        "SMTP_DELIVERY_FAILED",
        /invalid login|authentication|username and password not accepted|535/i.test(cause)
          ? "Gmail rejected the SMTP credentials. Confirm that SMTP_PASS is a Google App Password."
          : "The Gmail provider could not send the verification email. Please retry shortly.",
      );
    }
  }
}
