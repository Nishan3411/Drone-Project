export type EmailMessageType = "verification" | "password-reset";

export interface EmailMessage {
  type: EmailMessageType;
  to: string;
  subject: string;
  text: string;
  html?: string;
  idempotencyKey: string;
}

export interface EmailDeliveryResult {
  accepted: boolean;
  provider: "gmail" | "resend" | "test";
  messageId?: string;
}

export interface EmailProvider {
  readonly name: EmailDeliveryResult["provider"];
  send(message: EmailMessage): Promise<EmailDeliveryResult>;
}

export class EmailDeliveryError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 503,
  ) {
    super(message);
    this.name = "EmailDeliveryError";
  }
}
