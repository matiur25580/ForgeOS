import { Schema, model } from "mongoose";

export const PRODUCTION_ORDER_STATUSES = ["draft", "released", "in_progress", "completed", "cancelled"] as const;
export const OPERATION_STATUSES = ["pending", "ready", "in_progress", "completed", "blocked"] as const;
export const PRODUCTION_PRIORITIES = ["low", "normal", "high", "urgent"] as const;

const operationSchema = new Schema({
  sequence: { type: Number, required: true, min: 1 },
  code: { type: String, required: true, trim: true, uppercase: true, maxlength: 32 },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  status: { type: String, enum: OPERATION_STATUSES, default: "pending", required: true },
  productionLineCode: { type: String, trim: true, uppercase: true, maxlength: 32 },
  workCellCode: { type: String, trim: true, uppercase: true, maxlength: 32 },
  assetId: { type: Schema.Types.ObjectId, ref: "Asset" },
  assignedOperatorId: { type: Schema.Types.ObjectId, ref: "User" },
  shiftCode: { type: String, trim: true, uppercase: true, maxlength: 32 },
  actualGoodQuantity: { type: Number, min: 0, default: 0, required: true },
  scrapQuantity: { type: Number, min: 0, default: 0, required: true },
  startedAt: { type: Date },
  completedAt: { type: Date },
  completedBy: { type: Schema.Types.ObjectId, ref: "User" }
}, { _id: true });

const productionOrderSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  plantId: { type: Schema.Types.ObjectId, ref: "Plant", required: true, index: true },
  orderNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
  skuCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 48 },
  skuName: { type: String, required: true, trim: true, maxlength: 140 },
  plannedQuantity: { type: Number, required: true, min: 1 },
  actualGoodQuantity: { type: Number, required: true, min: 0, default: 0 },
  scrapQuantity: { type: Number, required: true, min: 0, default: 0 },
  status: { type: String, enum: PRODUCTION_ORDER_STATUSES, default: "draft", required: true },
  priority: { type: String, enum: PRODUCTION_PRIORITIES, default: "normal", required: true },
  dueDate: { type: Date },
  routing: { type: [operationSchema], required: true, validate: { validator: (items: unknown[]) => items.length > 0, message: "At least one routing operation is required." } },
  releasedAt: { type: Date },
  startedAt: { type: Date },
  completedAt: { type: Date },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  updatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true }
}, { timestamps: true, optimisticConcurrency: true });

productionOrderSchema.index({ organizationId: 1, orderNumber: 1 }, { unique: true });
productionOrderSchema.index({ organizationId: 1, plantId: 1, status: 1, dueDate: 1 });
productionOrderSchema.index({ organizationId: 1, skuCode: 1, createdAt: -1 });
export const ProductionOrder = model("ProductionOrder", productionOrderSchema);
