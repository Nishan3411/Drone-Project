import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { env } from "../config/env";
import { SupplyWorkflowError } from "../services/supply-workflow";

export function notFound(req: Request, res: Response) {
  res
    .status(404)
    .json({ error: { code: "NOT_FOUND", message: `${req.method} ${req.path} was not found` } });
}

export function errorHandler(error: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (error instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: error.issues[0]?.message ?? "Request validation failed",
        details: error.flatten(),
      },
    });
    return;
  }
  if (error instanceof SupplyWorkflowError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }
  if (error instanceof Error && "status" in error) {
    const typed = error as Error & { status: number; code?: string };
    res
      .status(typed.status)
      .json({ error: { code: typed.code ?? "REQUEST_FAILED", message: typed.message } });
    return;
  }
  console.error("Unhandled request error", error);
  // Raw messages can contain SQL or host names, so visitors of a public site never see them.
  const message =
    env.NODE_ENV !== "production" && error instanceof Error
      ? error.message
      : "Something went wrong on the server. Please try again.";
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message } });
}
