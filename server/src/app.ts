import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import pinoHttp from "pino-http";
import { env } from "./config/env";
import { databaseHealth } from "./db/mysql";
import { errorHandler, notFound } from "./middleware/errors";
import { apiRouter } from "./routes/api";

export function createApp() {
  const app = express();
  const allowedOrigins = new Set([
    env.CLIENT_URL,
    ...(process.env["VERCEL_URL"] ? [`https://${process.env["VERCEL_URL"]}`] : []),
    ...(env.NODE_ENV === "development" ? ["http://localhost:8080", "http://127.0.0.1:8080"] : []),
  ]);
  app.disable("x-powered-by");
  app.use(helmet({ crossOriginResourcePolicy: false }));
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.has(origin)) callback(null, true);
        else callback(new Error("Origin is not allowed"));
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(
    pinoHttp({
      redact: {
        paths: ["req.headers.authorization", "req.headers.cookie", "res.headers['set-cookie']"],
        censor: "[REDACTED]",
      },
    }),
  );
  app.use(
    "/api/auth/login",
    rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: true, legacyHeaders: false }),
  );
  app.use(
    [
      "/api/auth/register",
      "/api/auth/register/resend",
      "/api/auth/register/verify",
      "/api/auth/email/verify-link",
      "/api/auth/password/forgot",
      "/api/auth/password/reset",
      "/api/auth/email/request",
    ],
    rateLimit({ windowMs: 15 * 60_000, limit: 5, standardHeaders: true, legacyHeaders: false }),
  );
  app.use(
    "/api",
    rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: true, legacyHeaders: false }),
  );
  app.get("/health/live", (_req, res) =>
    res.json({
      status: "ok",
      mode: env.CONFIGURED_DATA_MODE,
      droneProvider: env.DRONE_PROVIDER,
      time: new Date().toISOString(),
    }),
  );
  app.get("/health/ready", async (_req, res) => {
    const database = await databaseHealth();
    const ready = env.DATA_MODE === "demo" || database.status === "connected";
    res.status(ready ? 200 : 503).json({
      status: ready ? "ready" : "degraded",
      database,
      mode: env.CONFIGURED_DATA_MODE,
      droneProvider: env.DRONE_PROVIDER,
    });
  });
  app.use("/api", apiRouter);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
