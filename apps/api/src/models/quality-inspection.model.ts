import { Schema, model } from "mongoose";

export const QUALITY_INSPECTION_STATUSES = ["draft", "completed", "voided"] as const;
const resultSchema = new Schema({
  checkCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 32 },
  observedValue: { type: Number },
  outcome: { type: String, enum: ["pass", "fail", "not_applicable"], required: true },
  note: { type: String, trim: true, maxlength: 500 },
  evidenceReference: { type: String, trim: true, maxlength: 500 }
}, { _id: false });
const qualityInspectionSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  plantId: { type: Schema.Types.ObjectId, ref: "Plant", required: true, index: true },
  planId: { type: Schema.Types.ObjectId, ref: "QualityPlan", required: true },
  planVersion: { type: Number, required: true, min: 1 },
  productionOrderId: { type: Schema.Types.ObjectId, ref: "ProductionOrder" },
  assetId: { type: Schema.Types.ObjectId, ref: "Asset" },
  lotCode: { type: String, trim: true, uppercase: true, maxlength: 60 },
  inspectionNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
  sampleSize: { type: Number, required: true, min: 1, max: 1000000 },
  results: { type: [resultSchema], required: true },
  status: { type: String, enum: QUALITY_INSPECTION_STATUSES, default: "draft", required: true },
  overallOutcome: { type: String, enum: ["pass", "fail"] },
  inspectedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  completedAt: { type: Date }
}, { timestamps: true, optimisticConcurrency: true });
qualityInspectionSchema.index({ organizationId: 1, inspectionNumber: 1 }, { unique: true });
qualityInspectionSchema.index({ organizationId: 1, plantId: 1, status: 1, createdAt: -1 });
qualityInspectionSchema.index({ organizationId: 1, productionOrderId: 1, createdAt: -1 });
export const QualityInspection = model("QualityInspection", qualityInspectionSchema);
