import { Schema, model } from "mongoose";

export const MATERIAL_CATEGORIES = ["raw_material", "component", "consumable", "packaging", "finished_good", "other"] as const;
export const MATERIAL_UNITS = ["each", "kg", "g", "tonne", "l", "ml", "m", "cm", "box", "pack", "set"] as const;
export const MATERIAL_STATUSES = ["active", "inactive"] as const;

const materialSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  materialCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 48 },
  name: { type: String, required: true, trim: true, maxlength: 140 },
  description: { type: String, trim: true, maxlength: 1000 },
  category: { type: String, enum: MATERIAL_CATEGORIES, required: true },
  unitOfMeasure: { type: String, enum: MATERIAL_UNITS, required: true },
  reorderPoint: { type: Number, min: 0, default: 0, required: true },
  status: { type: String, enum: MATERIAL_STATUSES, default: "active", required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  updatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true }
}, { timestamps: true, optimisticConcurrency: true });

materialSchema.index({ organizationId: 1, materialCode: 1 }, { unique: true });
materialSchema.index({ organizationId: 1, status: 1, name: 1 });
materialSchema.index({ organizationId: 1, category: 1, createdAt: -1 });

export const Material = model("Material", materialSchema);
