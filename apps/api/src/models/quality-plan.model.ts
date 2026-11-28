import { Schema, model } from "mongoose";

export const QUALITY_PLAN_STATUSES = ["active", "inactive"] as const;
const checkSchema = new Schema({
  code: { type: String, required: true, trim: true, uppercase: true, maxlength: 32 },
  name: { type: String, required: true, trim: true, maxlength: 140 },
  method: { type: String, required: true, trim: true, maxlength: 240 },
  unit: { type: String, trim: true, maxlength: 24 },
  minimum: { type: Number },
  maximum: { type: Number },
  required: { type: Boolean, default: true }
}, { _id: false });
const qualityPlanSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  plantId: { type: Schema.Types.ObjectId, ref: "Plant", required: true, index: true },
  planCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
  name: { type: String, required: true, trim: true, maxlength: 140 },
  description: { type: String, trim: true, maxlength: 1200 },
  appliesTo: { type: String, enum: ["production_order", "asset", "incoming_material"], required: true },
  checks: { type: [checkSchema], required: true, validate: { validator: (items: unknown[]) => items.length > 0 && items.length <= 40, message: "A plan requires 1–40 checks." } },
  status: { type: String, enum: QUALITY_PLAN_STATUSES, default: "active", required: true },
  version: { type: Number, min: 1, default: 1, required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  updatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true }
}, { timestamps: true, optimisticConcurrency: true });
qualityPlanSchema.index({ organizationId: 1, planCode: 1 }, { unique: true });
qualityPlanSchema.index({ organizationId: 1, plantId: 1, status: 1 });
qualityPlanSchema.index({ organizationId: 1, plantId: 1, appliesTo: 1, status: 1, updatedAt: -1 });
export const QualityPlan = model("QualityPlan", qualityPlanSchema);
