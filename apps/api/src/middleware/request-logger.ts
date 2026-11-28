import type { Request, Response, NextFunction } from "express";
import { writeLog } from "../observability/logger.js";

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const startedAt = process.hrtime.bigint();
  res.once("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const status = res.statusCode;
    const level = status >= 500 ? "error" : status >= 400 ? "warn" : "info";
    const route = req.route?.path;
    writeLog(level, "http.request.completed", {
      requestId: req.requestId ?? null,
      method: req.method,
      route: typeof route === "string" ? `${req.baseUrl}${route}` : "unmatched",
      status,
      durationMs: Math.round(durationMs * 100) / 100
    });
  });
  next();
}
