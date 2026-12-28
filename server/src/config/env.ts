import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  /** How many proxies sit in front of the server (most hosting providers: 1). */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  CLIENT_URL: z.string().default("http://localhost:3000"),
  DB_HOST: z.string().default("127.0.0.1"),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_NAME: z.string().default("aegis_drone"),
  DB_USER: z.string().default("aegis"),
  DB_PASSWORD: z.string().default(""),
  JWT_SECRET: z.string().min(32).default("development-only-secret-change-me-123456"),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(300).max(86400).default(3600),
  EMAIL_PROVIDER: z.enum(["auto", "gmail", "resend", "test"]).default("auto"),
  LOCAL_EMAIL_PREVIEW: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  EMAIL_WEBHOOK_URL: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().url().optional(),
  ),
  RESEND_API_KEY: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().min(10).optional(),
  ),
  RESEND_FROM_EMAIL: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z
      .string()
      .refine((value) => {
        const address = value.match(/<([^>]+)>$/)?.[1] ?? value;
        return z.string().email().safeParse(address.trim()).success;
      }, "RESEND_FROM_EMAIL must contain a valid email address")
      .optional(),
  ),
  SMTP_HOST: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().optional(),
  ),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_SECURE: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  SMTP_USER: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().email().optional(),
  ),
  SMTP_PASS: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().min(8).optional(),
  ),
  SMTP_FROM: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().optional(),
  ),
  EMAIL_FROM: z.string().email().default("security@aegis.local"),
  OTP_EXPIRY_SECONDS: z.coerce.number().int().min(60).max(1800).default(300),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
  OTP_RESEND_LIMIT: z.coerce.number().int().min(1).max(10).default(3),
  OTP_RESEND_WINDOW_SECONDS: z.coerce.number().int().min(60).default(900),
  /** People open emails late, so a link lives longer than a typed code. */
  EMAIL_LINK_EXPIRY_SECONDS: z.coerce.number().int().min(300).max(86400).default(3600),
  DATA_MODE: z.enum(["demo", "simulator", "live"]).default("demo"),
  /**
   * Where user accounts live. Outside demo mode that is always MySQL; demo mode can use MySQL
   * accounts too (real sign-up and sign-in) while the rescue scenario itself stays a demo.
   */
  ACCOUNT_STORE: z.enum(["memory", "mysql"]).default("memory"),
  DRONE_PROVIDER: z.enum(["demo", "simulator", "live"]).optional(),
  SIMULATOR_DEVICE_ID: z.string().min(3).default("SIM-DRONE-001"),
  SIMULATOR_DEVICE_SECRET: z.string().min(24).default("development-simulator-secret-change-me"),
  DRONE_HEARTBEAT_TIMEOUT_SECONDS: z.coerce.number().int().positive().default(15),
  DRONE_DISCONNECT_TIMEOUT_SECONDS: z.coerce.number().int().positive().default(30),
  DRONE_COMMAND_TIMEOUT_SECONDS: z.coerce.number().int().positive().default(10),
  TELEMETRY_PERSIST_EVERY: z.coerce.number().int().positive().default(5),
  DRONE_PAYLOAD_CAPACITY_KG: z.coerce.number().positive().default(10),
  SUPPLY_AUTHORIZATION_TTL_SECONDS: z.coerce.number().int().positive().default(300),
});

const parsed = schema.parse(process.env);

function missingEmailConfiguration(provider: "gmail" | "resend") {
  const required =
    provider === "gmail"
      ? (["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"] as const)
      : (["RESEND_API_KEY", "RESEND_FROM_EMAIL"] as const);
  return required.filter((key) => !parsed[key]);
}

const configuredEmailProvider = (() => {
  if (parsed.EMAIL_PROVIDER === "gmail" || parsed.EMAIL_PROVIDER === "resend") {
    const missing = missingEmailConfiguration(parsed.EMAIL_PROVIDER);
    if (missing.length)
      throw new Error(
        `${parsed.EMAIL_PROVIDER === "gmail" ? "GMAIL" : "RESEND"}_EMAIL_PROVIDER_MISCONFIGURED Missing ${missing.join(", ")}`,
      );
    return parsed.EMAIL_PROVIDER;
  }
  if (parsed.EMAIL_PROVIDER === "test") {
    if (
      parsed.NODE_ENV !== "test" &&
      parsed.DATA_MODE !== "demo" &&
      !(parsed.NODE_ENV === "development" && parsed.LOCAL_EMAIL_PREVIEW)
    )
      throw new Error("TEST_EMAIL_PROVIDER_NOT_ALLOWED outside test or demo mode");
    return "test" as const;
  }
  if (parsed.SMTP_HOST && parsed.SMTP_USER && parsed.SMTP_PASS && parsed.SMTP_FROM)
    return "gmail" as const;
  if (parsed.RESEND_API_KEY && parsed.RESEND_FROM_EMAIL) return "resend" as const;
  if (parsed.NODE_ENV === "test" || parsed.DATA_MODE === "demo") return "test" as const;
  throw new Error("EMAIL_PROVIDER_MISCONFIGURED No complete Gmail or Resend configuration found");
})();
/** The defaults above and the sample values in .env.example are public, so they protect nothing. */
function isPlaceholder(secret: string) {
  return /change-me|^replace-with/.test(secret);
}
const mysqlAccounts = parsed.DATA_MODE !== "demo" || parsed.ACCOUNT_STORE === "mysql";
if (parsed.NODE_ENV === "production") {
  if (isPlaceholder(parsed.JWT_SECRET))
    throw new Error("Invalid production configuration: JWT_SECRET must be explicitly configured");
  if (
    (parsed.DRONE_PROVIDER ?? parsed.DATA_MODE) === "simulator" &&
    isPlaceholder(parsed.SIMULATOR_DEVICE_SECRET)
  )
    throw new Error(
      "Invalid production configuration: SIMULATOR_DEVICE_SECRET must be explicitly configured",
    );
  if (mysqlAccounts && configuredEmailProvider === "test")
    throw new Error(
      "Invalid production configuration: accounts need a real EMAIL_PROVIDER to send sign-up and password emails",
    );
  if (mysqlAccounts && (!parsed.DB_PASSWORD || isPlaceholder(parsed.DB_PASSWORD)))
    throw new Error("Invalid production configuration: DB_PASSWORD must be explicitly configured");
}
const provider = parsed.DRONE_PROVIDER ?? parsed.DATA_MODE;
if (parsed.DATA_MODE === "live" && provider !== "live")
  throw new Error("Invalid configuration: DATA_MODE=live requires DRONE_PROVIDER=live");
if (parsed.DATA_MODE === "simulator" && provider !== "simulator")
  throw new Error("Invalid configuration: DATA_MODE=simulator requires DRONE_PROVIDER=simulator");
// Existing Phase 1-4 code uses DATA_MODE as its persistence switch. Simulator mode
// deliberately uses the live/MySQL path while retaining its externally reported mode.
export const env = {
  ...parsed,
  CONFIGURED_DATA_MODE: parsed.DATA_MODE,
  DATA_MODE: parsed.DATA_MODE === "simulator" ? ("live" as const) : parsed.DATA_MODE,
  MYSQL_ACCOUNTS: mysqlAccounts,
  DRONE_PROVIDER: provider,
  EMAIL_PROVIDER: configuredEmailProvider,
};
