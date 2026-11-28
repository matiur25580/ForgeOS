import { z } from "zod";
import { MAINTENANCE_PRIORITIES, MAINTENANCE_STATUSES, MAINTENANCE_TYPES } from "../models/maintenance-work-order.model.js";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const code = z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/).transform(value => value.toUpperCase());

export const createMaintenanceWorkOrderSchema = z.object({
  plantId: objectId,
  assetId: objectId,
  workOrderNumber: code,
  title: z.string().trim().min(3).max(140),
  description: z.string().trim().max(2000).optional(),
  type: z.enum(MAINTENANCE_TYPES),
  priority: z.enum(MAINTENANCE_PRIORITIES).default("normal"),
  assignedTechnicianId: objectId.optional(),
  dueAt: z.coerce.date().optional(),
  scheduledWorkStartAt: z.coerce.date().optional(),
  scheduledWorkEndAt: z.coerce.date().optional(),
  estimatedEffortMinutes: z.number().int().min(15).max(10080).optional(),
  requiredSkills: z.array(z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9][A-Za-z0-9_ -]*$/).transform(value => value.toLowerCase().replaceAll(" ", "_"))).max(20).default([]),
  plannedDowntimeStartAt: z.coerce.date().optional(),
  plannedDowntimeEndAt: z.coerce.date().optional()
}).strict().superRefine((value, context) => {
  const hasWorkStart = value.scheduledWorkStartAt !== undefined;
  const hasWorkEnd = value.scheduledWorkEndAt !== undefined;
  if (hasWorkStart !== hasWorkEnd) context.addIssue({ code: "custom", path: [hasWorkStart ? "scheduledWorkEndAt" : "scheduledWorkStartAt"], message: "Provide both scheduled work timestamps." });
  if (hasWorkStart && hasWorkEnd && value.scheduledWorkStartAt! >= value.scheduledWorkEndAt!) context.addIssue({ code: "custom", path: ["scheduledWorkEndAt"], message: "Scheduled work end must be later than its start." });
  if ((hasWorkStart || hasWorkEnd) !== (value.estimatedEffortMinutes !== undefined)) context.addIssue({ code: "custom", path: ["estimatedEffortMinutes"], message: "Scheduled work requires an estimated effort in minutes." });
  if (new Set(value.requiredSkills).size !== value.requiredSkills.length) context.addIssue({ code: "custom", path: ["requiredSkills"], message: "Required skill codes must be unique." });
  if (value.assignedTechnicianId && (!hasWorkStart || !hasWorkEnd || value.estimatedEffortMinutes === undefined)) context.addIssue({ code: "custom", path: ["assignedTechnicianId"], message: "A technician assignment requires a scheduled work window and estimated effort." });
  const hasStart = value.plannedDowntimeStartAt !== undefined;
  const hasEnd = value.plannedDowntimeEndAt !== undefined;
  if (hasStart !== hasEnd) context.addIssue({ code: "custom", path: [hasStart ? "plannedDowntimeEndAt" : "plannedDowntimeStartAt"], message: "Provide both planned downtime start and end timestamps." });
  if (hasStart && hasEnd && value.plannedDowntimeStartAt! >= value.plannedDowntimeEndAt!) context.addIssue({ code: "custom", path: ["plannedDowntimeEndAt"], message: "Planned downtime end must be later than its start." });
});

export const maintenanceListSchema = z.object({
  q: z.string().trim().max(120).optional(),
  plantId: objectId.optional(),
  assetId: objectId.optional(),
  status: z.enum(MAINTENANCE_STATUSES).optional(),
  type: z.enum(MAINTENANCE_TYPES).optional(),
  priority: z.enum(MAINTENANCE_PRIORITIES).optional(),
  assignedTechnicianId: objectId.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.enum(["createdAt", "dueAt", "priority", "workOrderNumber"]).default("createdAt"),
  order: z.enum(["asc", "desc"]).default("desc")
}).strict();

export const assignMaintenanceSchema = z.object({ assignedTechnicianId: objectId }).strict();
export const maintenanceStatusSchema = z.object({ status: z.enum(MAINTENANCE_STATUSES), completionNotes: z.string().trim().max(2000).optional() }).strict();
export const downtimeStartSchema = z.object({ reason: z.string().trim().max(300).optional() }).strict();
