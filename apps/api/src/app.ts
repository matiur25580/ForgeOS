import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { authRouter } from "./routes/auth.routes.js";
import { organizationRouter } from "./routes/organization.routes.js";
import { plantRouter } from "./routes/plant.routes.js";
import { assetRouter } from "./routes/asset.routes.js";
import { productionRouter } from "./routes/production.routes.js";
import { productionSchedulingRouter } from "./routes/production-scheduling.routes.js";
import { shiftCalendarRouter } from "./routes/shift-calendar.routes.js";
import { maintenanceRouter } from "./routes/maintenance.routes.js";
import { workforceRouter } from "./routes/workforce.routes.js";
import { qualityRouter } from "./routes/quality.routes.js";
import { operationsIntelligenceRouter } from "./routes/operations-intelligence.routes.js";
import { auditRouter } from "./routes/audit.routes.js";
import { auditIntegrationRouter } from "./routes/audit-integration.routes.js";
import { materialRouter, inventoryRouter } from "./routes/material-inventory.routes.js";
import { env } from "./config/env.js";
import { databaseReady } from "./config/database.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { requestContext } from "./middleware/request-context.js";
import { requestLogger } from "./middleware/request-logger.js";

let draining = false;

export function markDraining(): void {
  draining = true;
}

export const app = express();
app.disable("x-powered-by");
app.use(requestContext);
app.use(requestLogger);
app.use(helmet());
app.use(cors({ origin: env.WEB_ORIGIN, credentials: true, methods: ["GET", "POST", "PATCH", "PUT", "DELETE"] }));
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());
app.use(rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: "draft-7", legacyHeaders: false }));

app.use(`${env.API_PREFIX}/auth`, authRouter);
app.use(`${env.API_PREFIX}/organizations`, organizationRouter);
app.use(`${env.API_PREFIX}/plants`, plantRouter);
app.use(`${env.API_PREFIX}/assets`, assetRouter);
app.use(`${env.API_PREFIX}/production-orders`, productionRouter);
app.use(`${env.API_PREFIX}/production-schedules`, productionSchedulingRouter);
app.use(`${env.API_PREFIX}/shift-calendars`, shiftCalendarRouter);
app.use(`${env.API_PREFIX}/maintenance-work-orders`, maintenanceRouter);
app.use(`${env.API_PREFIX}/workforce`, workforceRouter);
app.use(`${env.API_PREFIX}/quality`, qualityRouter);
app.use(`${env.API_PREFIX}/operations-intelligence`, operationsIntelligenceRouter);
app.use(`${env.API_PREFIX}/audit`, auditRouter);
app.use(`${env.API_PREFIX}/audit/integrations`, auditIntegrationRouter);
app.use(`${env.API_PREFIX}/materials`, materialRouter);
app.use(`${env.API_PREFIX}/inventory`, inventoryRouter);

app.get(`${env.API_PREFIX}/health/live`, (_req, res) => {
  res.status(200).json({ success: true, data: { status: "live", service: "forgeos-api" } });
});
app.get(`${env.API_PREFIX}/health/ready`, (_req, res) => {
  const mongoConnected = databaseReady();
  const ready = mongoConnected && !draining;
  res.status(ready ? 200 : 503).json({ success: ready, data: { status: ready ? "ready" : "not_ready", dependencies: { mongodb: mongoConnected ? "connected" : "disconnected" }, draining } });
});
app.use(notFoundHandler);
app.use(errorHandler);
