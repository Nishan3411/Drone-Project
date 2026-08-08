import type { NextFunction, Request, Response } from "express";
import type { Role } from "../store/demo-store";
import { verifyAccessToken } from "../services/auth-session";
import { env } from "../config/env";
import { repositories } from "../repositories";

export async function authenticate(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Bearer token required" } });
    return;
  }
  try {
    const claims = await verifyAccessToken(header.slice(7));
    req.actor = { id: claims.id, role: claims.role, sid: claims.sid };
    next();
  } catch {
    res
      .status(401)
      .json({ error: { code: "INVALID_TOKEN", message: "Token is invalid or expired" } });
  }
}

export function requireRole(...allowed: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.actor || !allowed.includes(req.actor.role)) {
      res.status(403).json({ error: { code: "FORBIDDEN", message: "Insufficient permission" } });
      return;
    }
    next();
  };
}

export function requireMissionAccess(paramName = "id") {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (env.DATA_MODE === "demo" || req.actor?.role === "admin") return next();
    const missionId = String(req.params[paramName] ?? "");
    if (
      !req.actor ||
      !missionId ||
      !(await repositories.missions.userCanAccess(missionId, req.actor.id, req.actor.role))
    ) {
      return res.status(403).json({
        error: { code: "MISSION_ACCESS_DENIED", message: "Mission access is not assigned" },
      });
    }
    next();
  };
}
