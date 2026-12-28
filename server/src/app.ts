import cors from "cors";
import express, { type Request, type RequestHandler } from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import pinoHttp from "pino-http";
import { env } from "./config/env";
import { databaseHealth } from "./db/mysql";
import { errorHandler, notFound } from "./middleware/errors";
import { apiRouter } from "./routes/api";

const tooMany = {
  error: {
    code: "TOO_MANY_ATTEMPTS",
    message: "Too many attempts. Wait 15 minutes, then try again.",
  },
};

/** Browsers also send Origin on a page's own POSTs; those are never cross-site. */
function isSameHost(origin: string, host: string | undefined) {
  return URL.canParse(origin) && new URL(origin).host === host;
}

export function createApp({ site }: { site?: RequestHandler | undefined } = {}) {
  const app = express();
  const allowedOrigins = new Set([
    env.CLIENT_URL,
    ...(process.env["VERCEL_URL"] ? [`https://${process.env["VERCEL_URL"]}`] : []),
    ...(env.NODE_ENV === "development" ? ["http://localhost:5173", "http://127.0.0.1:5173"] : []),
  ]);
  app.disable("x-powered-by");
  // Behind a hosting provider's proxy every request comes from the proxy's address; without this
  // all visitors would share one rate limit.
  app.set("trust proxy", env.TRUST_PROXY);
  app.use(
    helmet({
      crossOriginResourcePolicy: false,
      strictTransportSecurity: { includeSubDomains: false },
      // Map providers check which site a restricted key is used from.
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'self'"],
          formAction: ["'self'"],
          // The page boots from inline scripts; the AI model runs as WebAssembly.
          scriptSrc: ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'", "blob:"],
          workerSrc: ["'self'", "blob:"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          fontSrc: ["'self'", "data:"],
          mediaSrc: ["'self'", "blob:", "data:"],
          // Map tiles can come from any https provider the site is configured with.
          imgSrc: ["'self'", "https:", "blob:", "data:"],
          connectSrc: ["'self'", "https:", "ws:", "wss:", "blob:", "data:"],
        },
      },
    }),
  );
  app.use(
    cors<Request>((req, callback) => {
      const origin = req.headers.origin;
      if (!origin || allowedOrigins.has(origin) || isSameHost(origin, req.headers.host))
        callback(null, { origin: true, credentials: true });
      else callback(Object.assign(new Error("Origin is not allowed"), { status: 403 }));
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
    rateLimit({
      windowMs: 15 * 60_000,
      limit: 10,
      // Only failed attempts count, so people sharing a network do not lock each other out.
      skipSuccessfulRequests: true,
      standardHeaders: true,
      legacyHeaders: false,
      message: tooMany,
    }),
  );
  // Requests that send an email, and requests that guess a link or code, are counted separately:
  // signing up must not use up the attempts needed to finish signing up.
  for (const paths of [
    ["/api/auth/register", "/api/auth/register/resend", "/api/auth/password/forgot"],
    ["/api/auth/email/verify-link", "/api/auth/password/reset"],
  ])
    app.use(
      paths,
      rateLimit({
        windowMs: 15 * 60_000,
        limit: 10,
        standardHeaders: true,
        legacyHeaders: false,
        message: tooMany,
      }),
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
  if (site) {
    app.use(["/api", "/health"], notFound);
    app.use(site);
  }
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
