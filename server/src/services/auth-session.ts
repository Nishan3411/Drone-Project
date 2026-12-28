import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { repositories } from "../repositories";
import { demoStore, type Role } from "../store/demo-store";
import type { Socket } from "socket.io";

export interface AccessClaims {
  id: string;
  role: Role;
  sid: string;
  iat: number;
  exp: number;
}

const demoSessions = new Map<string, { userId: string; expiresAt: number }>();
const tokenLifetimeSeconds = env.ACCESS_TOKEN_TTL_SECONDS;

export const demoAuthenticationAllowed = (mode: "demo" | "simulator" | "live") => mode === "demo";

export async function issueAccessToken(user: { id: string; role: Role }) {
  const sid = randomUUID();
  const expiresAt = new Date(Date.now() + tokenLifetimeSeconds * 1000);
  if (env.MYSQL_ACCOUNTS) await repositories.auth.createSession(sid, user.id, expiresAt);
  else demoSessions.set(sid, { userId: user.id, expiresAt: expiresAt.getTime() });
  return jwt.sign({ id: user.id, role: user.role, sid }, env.JWT_SECRET, {
    expiresIn: tokenLifetimeSeconds,
  });
}

export async function verifyAccessToken(token: string) {
  const claims = jwt.verify(token, env.JWT_SECRET) as AccessClaims;
  const active = env.MYSQL_ACCOUNTS
    ? await repositories.auth.sessionIsActive(claims.sid, claims.id)
    : demoSessions.get(claims.sid)?.userId === claims.id &&
      (demoSessions.get(claims.sid)?.expiresAt ?? 0) > Date.now() &&
      demoStore.users.some((user) => user.id === claims.id && user.status === "ACTIVE");
  if (!active) throw new Error("Session is inactive");
  return claims;
}

export async function revokeAccessToken(claims: Pick<AccessClaims, "sid" | "id">) {
  if (env.MYSQL_ACCOUNTS) await repositories.auth.revokeSession(claims.sid, claims.id);
  else demoSessions.delete(claims.sid);
}

export async function authenticateSocket(socket: Socket, next: (error?: Error) => void) {
  const token = socket.handshake.auth.token;
  if (typeof token !== "string") return next(new Error("Authentication required"));
  try {
    const claims = await verifyAccessToken(token);
    socket.data.actor = { id: claims.id, role: claims.role, sid: claims.sid };
    next();
  } catch {
    next(new Error("Invalid authentication token"));
  }
}
