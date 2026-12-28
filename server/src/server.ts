import { createServer } from "node:http";
import { Server } from "socket.io";
import { createApp } from "./app";
import { loadSite } from "./site";
import { env } from "./config/env";
import { registerMissionSocket } from "./sockets/mission-socket";
import { authenticateSocket } from "./services/auth-session";
import { initializeDroneRuntime } from "./services/drone-runtime";

// Last-resort safety net: log stray async failures instead of letting Node terminate the API.
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection", reason);
});

// `npm start` serves the built website too; in development Vite does that.
const site = env.NODE_ENV === "production" ? await loadSite() : undefined;
if (env.NODE_ENV === "production" && !site)
  console.warn("No built website found, serving the API only. Run `npm run build` first.");
const app = createApp({ site });
const httpServer = createServer(app);
const io = new Server(httpServer, { cors: { origin: env.CLIENT_URL, credentials: true } });
app.set("io", io);
io.use(authenticateSocket);
registerMissionSocket(io);
void initializeDroneRuntime(io).catch((error) => {
  console.error("Drone runtime initialization failed", error);
  process.exitCode = 1;
  httpServer.close();
});

httpServer.listen(env.PORT, () => {
  console.log(
    `AeroGuard ${site ? "website and API" : "API"} listening on http://localhost:${env.PORT} (${env.CONFIGURED_DATA_MODE} mode, ${env.DRONE_PROVIDER} drone provider)`,
  );
});

function shutdown(signal: string) {
  console.log(`${signal} received; shutting down`);
  io.close(() => httpServer.close(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
