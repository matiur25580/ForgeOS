import { z } from "zod";
import { PRODUCT_DISPOSITIONS } from "../models/non-conformance.model.js";

const objectId = z.string().regex(/^[a-f\\d]{24}$/i);
const code = (max = 40) => z.string().trim().min(2).max(max).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/).transform(value => value.toUpperCase());
const checkSchema = z.object({
  code: code(32), name: z.string().trim().min(2).max(140),
  method: z.string().trim().min(2).max(240), unit: z.string().trim().max(24).optional(),
  minimum: z.number().optional(), maximum: z.number().optional(), required: z.boolean().default(true)
}).strict().superRefine((value, ctx) => {
  if (value.minimum !== undefined && value.maximum !== undefined && value.minimum > value.maximum) ctx.addIssue({ code: "custom", path: ["minimum"], message: "Minimum must not exceed maximum." });
});
export const createQualityPlanSchema = z.object({
  plantId: objectId, planCode: code(), name: z.string().trim().min(2).max(140),
  description: z.string().trim().max(1200).optional(),
  appliesTo: z.enum(["production_order", "asset", "incoming_material"]),
  checks: z.array(checkSchema).min(1).max(40)
}).strict().superRefine((value, ctx) => {
  const codes = value.checks.map(check => check.code);
  if (new Set(codes).size !== codes.length) ctx.addIssue({ code: "custom", path: ["checks"], message: "Check codes must be unique within a plan." });
});
export const qualityPlanListSchema = z.object({
  plantId: objectId.optional(), status: z.enum(["active", "inactive"]).optional(),
  appliesTo: z.enum(["production_order", "asset", "incoming_material"]).optional(),
  q: z.string().trim().max(120).optional(), page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20)
}).strict();
const resultSchema = z.object({
  checkCode: code(32), observedValue: z.number().optional(),
  outcome: z.enum(["pass", "fail", "not_applicable"]),
  note: z.string().trim().max(500).optional(), evidenceReference: z.string().trim().max(500).optional()
}).strict();
export const createInspectionSchema = z.object({
  planId: objectId, inspectionNumber: code(), productionOrderId: objectId.optional(),
  assetId: objectId.optional(), lotCode: code(60).optional(),
  sampleSize: z.number().int().min(1).max(1000000), results: z.array(resultSchema).min(1).max(40)
}).strict().superRefine((value, ctx) => {
  const codes = value.results.map(result => result.checkCode);
  if (new Set(codes).size !== codes.length) ctx.addIssue({ code: "custom", path: ["results"], message: "Each plan check may appear only once." });
});
export const inspectionListSchema = z.object({
  plantId: objectId.optional(), status: z.enum(["draft", "completed", "voided"]).optional(),
  productionOrderId: objectId.optional(), q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20)
}).strict();
export const dispositionSchema = z.object({
  disposition: z.enum(PRODUCT_DISPOSITIONS), dispositionNotes: z.string().trim().min(3).max(1200)
}).strict();
export const createCorrectiveActionSchema = z.object({
  actionNumber: code(), nonConformanceId: objectId, title: z.string().trim().min(3).max(160),
  rootCause: z.string().trim().max(2000).optional(), actionPlan: z.string().trim().min(5).max(2400),
  assignedTo: objectId, dueAt: z.coerce.date().optional()
}).strict();
export const correctiveActionStatusSchema = z.object({
  status: z.enum(["open", "in_progress", "verification", "completed", "cancelled"]),
  verificationNotes: z.string().trim().max(1200).optional()
}).strict();
export const qualityListSchema = z.object({
  plantId: objectId.optional(), status: z.string().trim().max(30).optional(),
  severity: z.enum(["minor", "major", "critical"]).optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20)
}).strict();
