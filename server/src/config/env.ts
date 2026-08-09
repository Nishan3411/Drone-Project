import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_URL: z.string().default("http://localhost:3000"),
  DB_HOST: z.string().default("127.0.0.1"),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_NAME: z.string().default("aegis_drone"),
  DB_USER: z.string().default("aegis"),
  DB_PASSWORD: z.string().default(""),
  JWT_SECRET: z.string().min(32).default("development-only-secret-change-me-123456"),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(300).max(86400).default(3600),
  EMAIL_WEBHOOK_URL: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().url().optional(),
  ),
  RESEND_API_KEY: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().min(10).optional(),
  ),
  EMAIL_FROM: z.string().email().default("security@aegis.local"),
  AUTH_CODE_TTL_SECONDS: z.coerce.number().int().min(300).max(1800).default(600),
  DATA_MODE: z.enum(["demo", "live"]).default("demo"),
  TELEMETRY_PERSIST_EVERY: z.coerce.number().int().positive().default(5),
  DRONE_PAYLOAD_CAPACITY_KG: z.coerce.number().positive().default(10),
  SUPPLY_AUTHORIZATION_TTL_SECONDS: z.coerce.number().int().positive().default(300),
});

export const env = schema.parse(process.env);
