import { z } from "zod";
import { PRODUCTION_SCHEDULE_STATUSES } from "../models/production-schedule.model.js";

const objectId = z.string().regex(/^[a-f\\d]{24}$/i);
const resource = z.object({
  resourceType: z.enum(["asset", "work_cell"]),
  assetId: objectId.optional(),
  workCellCode: z.string().trim().min(2).max(32).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/).transform(value => value.toUpperCase()).optional()
}).strict().superRefine((value, context) => {
  if (value.resourceType === "asset" && (!value.assetId || value.workCellCode)) context.addIssue({ code: "custom", path: ["assetId"], message: "An asset resource requires only assetId." });
  if (value.resourceType === "work_cell" && (!value.workCellCode || value.assetId)) context.addIssue({ code: "custom", path: ["workCellCode"], message: "A work-cell resource requires only workCellCode." });
});

export const createProductionScheduleSchema = z.object({
  plantId: objectId,
  productionOrderId: objectId,
  operationId: objectId,
  ...resource.shape,
  scheduledStartAt: z.coerce.date(),
  durationMinutes: z.number().int().min(1).max(10080),
  notes: z.string().trim().max(500).optional()
}).strict().superRefine((value, context) => {
  if (!Number.isFinite(value.scheduledStartAt.getTime())) context.addIssue({ code: "custom", path: ["scheduledStartAt"], message: "A valid start time is required." });
  if (value.resourceType === "asset" && (!value.assetId || value.workCellCode)) context.addIssue({ code: "custom", path: ["assetId"], message: "An asset resource requires only assetId." });
  if (value.resourceType === "work_cell" && (!value.workCellCode || value.assetId)) context.addIssue({ code: "custom", path: ["workCellCode"], message: "A work-cell resource requires only workCellCode." });
});

export const updateProductionScheduleSchema = z.object({
  scheduledStartAt: z.coerce.date(),
  durationMinutes: z.number().int().min(1).max(10080),
  reason: z.string().trim().min(3).max(500)
}).strict();

export const productionScheduleListSchema = z.object({
  plantId: objectId.optional(),
  status: z.enum(PRODUCTION_SCHEDULE_STATUSES).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30)
}).strict().refine(value => !value.from || !value.to || value.from < value.to, { message: "The from date must be earlier than the to date." });

export const productionScheduleStatusSchema = z.object({ status: z.enum(["published", "cancelled"]) }).strict();
