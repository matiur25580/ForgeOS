import { app, markDraining } from "./app.js";
import { connectDatabase, disconnectDatabase } from "./config/database.js";
import { env } from "./config/env.js";
import { errorType, writeLog } from "./observability/logger.js";

type HttpServer = ReturnType<typeof app.listen>;
let server: HttpServer | undefined;
let shutdownPromise: Promise<void> | undefined;

async function start(): Promise<void> {
  await connectDatabase();
  server = app.listen(env.API_PORT, () => {
    writeLog("info", "service.started", { port: env.API_PORT, environment: env.NODE_ENV });
  });
  server.on("error", (error: Error) => {
    writeLog("error", "http.server.error", { errorType: errorType(error) });
    void shutdown("server-error");
  });
}

async function shutdown(signal: string): Promise<void> {
  if (shutdownPromise) return shutdownPromise;
  shutdownPromise = (async () => {
    markDraining();
    writeLog("info", "service.shutdown.started", { signal });
    let failed = false;
    const activeServer = server;
    if (activeServer) {
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(() => {
          writeLog("warn", "service.shutdown.http_timeout", { timeoutMs: env.SHUTDOWN_TIMEOUT_MS });
          activeServer.closeAllConnections();
        }, env.SHUTDOWN_TIMEOUT_MS);
        timeout.unref();
        activeServer.close((error) => {
          clearTimeout(timeout);
          if (error) {
            failed = true;
            writeLog("error", "service.shutdown.http_error", { errorType: errorType(error) });
          }
          resolve();
        });
        activeServer.closeIdleConnections();
      });
    }
    try {
      await disconnectDatabase();
    } catch (error) {
      failed = true;
      writeLog("error", "service.shutdown.database_error", { errorType: errorType(error) });
    }
    writeLog(failed ? "error" : "info", "service.shutdown.completed", { signal, outcome: failed ? "degraded" : "clean" });
    if (failed) process.exitCode = 1;
  })();
  return shutdownPromise;
}

process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("uncaughtException", (error: Error) => {
  writeLog("error", "process.uncaught_exception", { errorType: errorType(error) });
  void shutdown("uncaughtException").finally(() => { process.exitCode = 1; });
});
process.on("unhandledRejection", (reason: unknown) => {
  writeLog("error", "process.unhandled_rejection", { errorType: errorType(reason) });
  void shutdown("unhandledRejection").finally(() => { process.exitCode = 1; });
});

start().catch((error: unknown) => {
  writeLog("error", "service.startup.failed", { errorType: errorType(error) });
  void shutdown("startup-failure").finally(() => { process.exitCode = 1; });
});
