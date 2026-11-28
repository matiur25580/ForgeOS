import { Schema, model } from "mongoose";

export const PRODUCTION_SCHEDULE_STATUSES = ["planned", "published", "cancelled"] as const;

const revisionSchema = new Schema({
  revision: { type: Number, required: true, min: 1 },
  scheduledStartAt: { type: Date, required: true },
  scheduledEndAt: { type: Date, required: true },
  durationMinutes: { type: Number, required: true, min: 1 },
  resourceType: { type: String, enum: ["asset", "work_cell"], required: true },
  assetId: { type: Schema.Types.ObjectId, ref: "Asset" },
  workCellCode: { type: String, trim: true, uppercase: true, maxlength: 32 },
  reason: { type: String, trim: true, maxlength: 500 },
  changedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  changedAt: { type: Date, required: true, default: Date.now }
}, { _id: false });

const productionScheduleSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  plantId: { type: Schema.Types.ObjectId, ref: "Plant", required: true, index: true },
  productionOrderId: { type: Schema.Types.ObjectId, ref: "ProductionOrder", required: true, index: true },
  operationId: { type: Schema.Types.ObjectId, required: true },
  resourceType: { type: String, enum: ["asset", "work_cell"], required: true },
  assetId: { type: Schema.Types.ObjectId, ref: "Asset" },
  workCellCode: { type: String, trim: true, uppercase: true, maxlength: 32 },
  scheduledStartAt: { type: Date, required: true },
  scheduledEndAt: { type: Date, required: true },
  durationMinutes: { type: Number, required: true, min: 1, max: 10080 },
  status: { type: String, enum: PRODUCTION_SCHEDULE_STATUSES, default: "planned", required: true },
  revision: { type: Number, required: true, default: 1, min: 1 },
  revisions: { type: [revisionSchema], default: [] },
  notes: { type: String, trim: true, maxlength: 500 },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  updatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  publishedAt: { type: Date },
  cancelledAt: { type: Date }
}, { timestamps: true, optimisticConcurrency: true });

productionScheduleSchema.index({ organizationId: 1, plantId: 1, scheduledStartAt: 1, status: 1 });
productionScheduleSchema.index({ organizationId: 1, productionOrderId: 1, operationId: 1 }, { unique: true });
productionScheduleSchema.index({ organizationId: 1, assetId: 1, scheduledStartAt: 1, scheduledEndAt: 1, status: 1 });
productionScheduleSchema.index({ organizationId: 1, plantId: 1, workCellCode: 1, scheduledStartAt: 1, scheduledEndAt: 1, status: 1 });

export const ProductionSchedule = model("ProductionSchedule", productionScheduleSchema);
