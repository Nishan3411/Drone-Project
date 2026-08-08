import { createServer } from "node:http";
import { Server } from "socket.io";
import { createApp } from "./app";
import { env } from "./config/env";
import { registerMissionSocket } from "./sockets/mission-socket";
import jwt from "jsonwebtoken";

const httpServer = createServer(createApp());
const io = new Server(httpServer, { cors: { origin: env.CLIENT_URL, credentials: true } });
io.use((socket, next) => {
  if (env.DATA_MODE === "demo") return next();
  const token = socket.handshake.auth.token;
  if (typeof token !== "string") return next(new Error("Authentication required"));
  try {
    jwt.verify(token, env.JWT_SECRET);
    next();
  } catch {
    next(new Error("Invalid authentication token"));
  }
});
registerMissionSocket(io);

httpServer.listen(env.PORT, () => {
  console.log(`Aegis API listening on http://localhost:${env.PORT} (${env.DATA_MODE} mode)`);
});

function shutdown(signal: string) {
  console.log(`${signal} received; shutting down`);
  io.close(() => httpServer.close(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
