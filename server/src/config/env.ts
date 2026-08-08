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
  DATA_MODE: z.enum(["demo", "live"]).default("demo"),
  TELEMETRY_PERSIST_EVERY: z.coerce.number().int().positive().default(5),
});

export const env = schema.parse(process.env);
