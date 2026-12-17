import { request as httpsRequest } from "node:https";
import { isIPv4 } from "node:net";
import type { EmailMessage, EmailProvider } from "../types";
import { EmailDeliveryError } from "../types";

type ProviderResponse = { ok: boolean; status: number; json: () => Promise<unknown> };
type DnsJsonResponse = { Status?: number; Answer?: Array<{ type?: number; data?: string }> };

async function resolveWithDoh() {
  const response = await fetch("https://8.8.8.8/resolve?name=api.resend.com&type=A", {
    headers: { accept: "application/dns-json" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error("Secure DNS lookup failed");
  const result = (await response.json()) as DnsJsonResponse;
  const address = result.Answer?.find(
    (answer) => answer.type === 1 && typeof answer.data === "string" && isIPv4(answer.data),
  )?.data;
  if (result.Status !== 0 || !address) throw new Error("Secure DNS returned no valid address");
  return address;
}

async function post(
  apiKey: string,
  body: string,
  idempotencyKey: string,
): Promise<ProviderResponse> {
  const headers = {
    authorization: `Bearer ${apiKey}`,
    "content-type": "application/json",
    "user-agent": "AeroGuard/1.0",
    "idempotency-key": idempotencyKey,
  };
  try {
    return await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(4_000),
    });
  } catch {
    const address = await resolveWithDoh();
    return new Promise<ProviderResponse>((resolve, reject) => {
      const request = httpsRequest(
        {
          hostname: "api.resend.com",
          port: 443,
          path: "/emails",
          method: "POST",
          headers: { ...headers, "content-length": Buffer.byteLength(body) },
          lookup: (_hostname, options, callback) => {
            if (typeof options === "object" && options.all) {
              callback(null, [{ address, family: 4 }]);
              return;
            }
            callback(null, address, 4);
          },
          timeout: 10_000,
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
          response.on("end", () => {
            const responseBody = Buffer.concat(chunks).toString("utf8");
            resolve({
              ok: (response.statusCode ?? 500) >= 200 && (response.statusCode ?? 500) < 300,
              status: response.statusCode ?? 500,
              json: async () => JSON.parse(responseBody || "{}") as unknown,
            });
          });
        },
      );
      request.on("timeout", () => request.destroy(new Error("Resend request timed out")));
      request.on("error", reject);
      request.end(body);
    });
  }
}

export class ResendEmailProvider implements EmailProvider {
  readonly name = "resend" as const;

  constructor(private readonly config: { apiKey: string; from: string }) {}

  async send(message: EmailMessage) {
    try {
      const response = await post(
        this.config.apiKey,
        JSON.stringify({
          from: this.config.from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
        }),
        message.idempotencyKey,
      );
      const body = (await response.json().catch(() => ({}))) as {
        id?: string;
        message?: string;
      };
      if (!response.ok) {
        const restricted =
          this.config.from.toLowerCase().includes("onboarding@resend.dev") &&
          /only send testing emails to your own email address|verify a domain/i.test(
            body.message ?? "",
          );
        throw new EmailDeliveryError(
          restricted ? "RESEND_TEST_RECIPIENT_RESTRICTED" : "EMAIL_PROVIDER_REJECTED",
          restricted
            ? "Resend test mode can send only to the email address registered with the Resend account."
            : "The Resend provider rejected the verification email.",
        );
      }
      return {
        accepted: true,
        provider: this.name,
        ...(body.id ? { messageId: body.id } : {}),
      };
    } catch (error) {
      if (error instanceof EmailDeliveryError) throw error;
      throw new EmailDeliveryError(
        "EMAIL_PROVIDER_UNREACHABLE",
        "The Resend provider is temporarily unreachable. Please retry shortly.",
      );
    }
  }
}
