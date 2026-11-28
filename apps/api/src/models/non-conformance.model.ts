import { Schema, model } from "mongoose";

export const NON_CONFORMANCE_STATUSES = ["open", "under_review", "dispositioned", "closed"] as const;
export const PRODUCT_DISPOSITIONS = ["rework", "reject", "use_as_is", "return_to_supplier"] as const;
const nonConformanceSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  plantId: { type: Schema.Types.ObjectId, ref: "Plant", required: true, index: true },
  inspectionId: { type: Schema.Types.ObjectId, ref: "QualityInspection", required: true },
  productionOrderId: { type: Schema.Types.ObjectId, ref: "ProductionOrder" },
  assetId: { type: Schema.Types.ObjectId, ref: "Asset" },
  ncNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
  checkCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 32 },
  description: { type: String, required: true, trim: true, maxlength: 1200 },
  severity: { type: String, enum: ["minor", "major", "critical"], default: "major", required: true },
  status: { type: String, enum: NON_CONFORMANCE_STATUSES, default: "open", required: true },
  disposition: { type: String, enum: PRODUCT_DISPOSITIONS },
  dispositionNotes: { type: String, trim: true, maxlength: 1200 },
  quantityAffected: { type: Number, min: 1, default: 1, required: true },
  raisedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  dispositionedBy: { type: Schema.Types.ObjectId, ref: "User" },
  closedAt: { type: Date }
}, { timestamps: true, optimisticConcurrency: true });
nonConformanceSchema.index({ organizationId: 1, ncNumber: 1 }, { unique: true });
nonConformanceSchema.index({ organizationId: 1, plantId: 1, status: 1, severity: 1 });
nonConformanceSchema.index({ organizationId: 1, plantId: 1, status: 1, createdAt: -1 });
nonConformanceSchema.index({ organizationId: 1, plantId: 1, status: 1, severity: 1, createdAt: -1 });
nonConformanceSchema.index({ organizationId: 1, inspectionId: 1 });
export const NonConformance = model("NonConformance", nonConformanceSchema);
