import { Schema, model } from "mongoose";

const workforceProfileSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  plantIds: { type: [Schema.Types.ObjectId], ref: "Plant", default: [] },
  skills: { type: [String], default: [] },
  weeklyCapacityMinutes: { type: Number, required: true, default: 2400, min: 60, max: 10080 },
  status: { type: String, enum: ["active", "inactive"], default: "active", required: true },
  updatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true }
}, { timestamps: true, optimisticConcurrency: true });

workforceProfileSchema.index({ organizationId: 1, userId: 1 }, { unique: true });
workforceProfileSchema.index({ organizationId: 1, status: 1, plantIds: 1 });
workforceProfileSchema.index({ organizationId: 1, skills: 1, status: 1 });
export const WorkforceProfile = model("WorkforceProfile", workforceProfileSchema);
