import { env } from "../config/env.js";

export type LogLevel = "debug" | "info" | "warn" | "error";
type LogFields = Record<string, string | number | boolean | null | undefined>;

const priorities: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export function writeLog(level: LogLevel, event: string, fields: LogFields = {}): void {
  if (priorities[level] < priorities[env.LOG_LEVEL]) return;
  const record = {
    timestamp: new Date().toISOString(),
    level,
    service: "forgeos-api",
    event,
    ...fields
  };
  const line = `${JSON.stringify(record)}\n`;
  if (level === "error") process.stderr.write(line);
  else process.stdout.write(line);
}

export function errorType(error: unknown): string {
  if (error instanceof Error) return error.name || "Error";
  return typeof error;
}
