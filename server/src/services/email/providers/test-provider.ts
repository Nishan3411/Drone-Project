import type { EmailMessage, EmailProvider } from "../types";

const captured: EmailMessage[] = [];

export class TestEmailProvider implements EmailProvider {
  readonly name = "test" as const;
  async send(message: EmailMessage) {
    captured.push(structuredClone(message));
    return { accepted: true, provider: this.name, messageId: `test-${captured.length}` };
  }
}

export const testMailbox = {
  all: () => captured.map((message) => structuredClone(message)),
  clear: () => captured.splice(0, captured.length),
};
