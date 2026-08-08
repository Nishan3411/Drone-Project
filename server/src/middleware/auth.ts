import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import type { Role } from "../store/demo-store";

export function authenticate(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (env.DATA_MODE === "demo" && !header) {
    req.actor = { id: "OPS-114", role: "commander" };
    next();
    return;
  }
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Bearer token required" } });
    return;
  }
  try {
    req.actor = jwt.verify(header.slice(7), env.JWT_SECRET) as { id: string; role: Role };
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
