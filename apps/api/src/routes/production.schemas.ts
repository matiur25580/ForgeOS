import { z } from "zod";
import { PRODUCTION_PRIORITIES, PRODUCTION_ORDER_STATUSES } from "../models/production-order.model.js";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const code = (max: number) => z.string().trim().min(2).max(max).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/).transform(value => value.toUpperCase());
const operation = z.object({
  sequence: z.number().int().min(1),
  code: code(32),
  name: z.string().trim().min(2).max(120),
  productionLineCode: code(32).optional(),
  workCellCode: code(32).optional(),
  assetId: objectId.optional(),
  assignedOperatorId: objectId.optional(),
  shiftCode: code(32).optional()
}).strict();

export const createProductionOrderSchema = z.object({
  plantId: objectId,
  orderNumber: code(40),
  skuCode: code(48),
  skuName: z.string().trim().min(2).max(140),
  plannedQuantity: z.number().int().min(1).max(100000000),
  priority: z.enum(PRODUCTION_PRIORITIES).default("normal"),
  dueDate: z.coerce.date().optional(),
  routing: z.array(operation).min(1).max(30)
}).strict().superRefine((value, context) => {
  const sequences = value.routing.map(item => item.sequence);
  if (new Set(sequences).size !== sequences.length) context.addIssue({ code: "custom", path: ["routing"], message: "Routing sequence numbers must be unique." });
  if (sequences.some((sequence, index) => index > 0 && sequence <= sequences[index - 1]!)) context.addIssue({ code: "custom", path: ["routing"], message: "Routing operations must be ordered by ascending sequence." });
});

export const productionOrderListSchema = z.object({
  q: z.string().trim().max(120).optional(),
  plantId: objectId.optional(),
  status: z.enum(PRODUCTION_ORDER_STATUSES).optional(),
  priority: z.enum(PRODUCTION_PRIORITIES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.enum(["createdAt", "dueDate", "orderNumber", "status"]).default("createdAt"),
  order: z.enum(["asc", "desc"]).default("desc")
}).strict();

export const orderStatusSchema = z.object({ status: z.enum(PRODUCTION_ORDER_STATUSES) }).strict();
export const operationOutputSchema = z.object({
  goodQuantity: z.number().int().min(0).max(100000000),
  scrapQuantity: z.number().int().min(0).max(100000000),
  note: z.string().trim().max(500).optional()
}).strict().refine(value => value.goodQuantity + value.scrapQuantity > 0, { message: "Reported output must include at least one good or scrap unit." });
