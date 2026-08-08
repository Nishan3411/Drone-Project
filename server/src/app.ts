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
  app.disable("x-powered-by");
  app.use(helmet({ crossOriginResourcePolicy: false }));
  app.use(cors({ origin: env.CLIENT_URL, credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(pinoHttp());
  app.use(
    "/api",
    rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: true, legacyHeaders: false }),
  );
  app.get("/health/live", (_req, res) =>
    res.json({ status: "ok", mode: env.DATA_MODE, time: new Date().toISOString() }),
  );
  app.get("/health/ready", async (_req, res) => {
    const database = await databaseHealth();
    const ready = env.DATA_MODE === "demo" || database.status === "connected";
    res
      .status(ready ? 200 : 503)
      .json({ status: ready ? "ready" : "degraded", database, mode: env.DATA_MODE });
  });
  app.use("/api", apiRouter);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
