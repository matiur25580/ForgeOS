import { z } from "zod";
import { MATERIAL_CATEGORIES, MATERIAL_STATUSES, MATERIAL_UNITS } from "../models/material.model.js";
import { INVENTORY_LOT_STATUSES } from "../models/inventory-lot.model.js";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const code = (max: number) => z.string().trim().min(2).max(max).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/).transform(value => value.toUpperCase());
const hasThreeDecimalPlaces = (value: number) => Math.abs(value * 1000 - Math.round(value * 1000)) < 1e-8;
const quantity = z.number().finite().positive().max(1000000000).refine(hasThreeDecimalPlaces, { message: "Quantity supports at most three decimal places." });

export const createMaterialSchema = z.object({
  materialCode: code(48),
  name: z.string().trim().min(2).max(140),
  description: z.string().trim().max(1000).optional(),
  category: z.enum(MATERIAL_CATEGORIES),
  unitOfMeasure: z.enum(MATERIAL_UNITS),
  reorderPoint: z.number().finite().min(0).max(1000000000).refine(hasThreeDecimalPlaces, { message: "Reorder point supports at most three decimal places." }).default(0)
}).strict();

export const updateMaterialSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  description: z.string().trim().max(1000).optional(),
  category: z.enum(MATERIAL_CATEGORIES).optional(),
  reorderPoint: z.number().finite().min(0).max(1000000000).refine(value => Number.isInteger(value * 1000), { message: "Reorder point supports at most three decimal places." }).optional(),
  status: z.enum(MATERIAL_STATUSES).optional()
}).strict().refine(value => Object.keys(value).length > 0, { message: "At least one material field must be supplied." });

export const materialListSchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.enum(MATERIAL_CATEGORIES).optional(),
  status: z.enum(MATERIAL_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.enum(["name", "materialCode", "createdAt", "updatedAt"]).default("createdAt"),
  order: z.enum(["asc", "desc"]).default("desc")
}).strict();

export const receiveInventorySchema = z.object({
  plantId: objectId,
  materialId: objectId,
  lotCode: code(64),
  quantity,
  supplierName: z.string().trim().min(1).max(140).optional(),
  supplierLotCode: z.string().trim().min(1).max(100).optional(),
  expiryDate: z.coerce.date().optional(),
  reference: z.string().trim().max(120).optional()
}).strict();

export const inventoryTransactionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("issue"),
    quantity,
    productionOrderId: objectId.optional(),
    reason: z.string().trim().min(3).max(500),
    reference: z.string().trim().max(120).optional()
  }).strict(),
  z.object({
    type: z.literal("adjustment"),
    direction: z.enum(["increase", "decrease"]),
    quantity,
    reason: z.string().trim().min(3).max(500),
    reference: z.string().trim().max(120).optional()
  }).strict()
]);

export const inventoryLotListSchema = z.object({
  plantId: objectId.optional(),
  materialId: objectId.optional(),
  status: z.enum(INVENTORY_LOT_STATUSES).optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  sort: z.enum(["receivedAt", "expiryDate", "lotCode", "updatedAt"]).default("receivedAt"),
  order: z.enum(["asc", "desc"]).default("desc")
}).strict();

export const inventoryLotParamsSchema = z.object({ lotId: objectId }).strict();

export const inventoryLotStatusSchema = z.object({ status: z.enum(["active", "blocked"]) }).strict();

export const inventoryMovementListSchema = z.object({
  plantId: objectId.optional(),
  materialId: objectId.optional(),
  lotId: objectId.optional(),
  productionOrderId: objectId.optional(),
  type: z.enum(["receipt", "issue", "adjustment_in", "adjustment_out"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30)
}).strict();
