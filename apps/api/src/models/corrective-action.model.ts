import { Schema, model } from "mongoose";

export const CORRECTIVE_ACTION_STATUSES = ["open", "in_progress", "verification", "completed", "cancelled"] as const;
const correctiveActionSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  plantId: { type: Schema.Types.ObjectId, ref: "Plant", required: true, index: true },
  nonConformanceId: { type: Schema.Types.ObjectId, ref: "NonConformance", required: true },
  actionNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  rootCause: { type: String, trim: true, maxlength: 2000 },
  actionPlan: { type: String, required: true, trim: true, maxlength: 2400 },
  assignedTo: { type: Schema.Types.ObjectId, ref: "User", required: true },
  dueAt: { type: Date },
  status: { type: String, enum: CORRECTIVE_ACTION_STATUSES, default: "open", required: true },
  verificationNotes: { type: String, trim: true, maxlength: 1200 },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  completedAt: { type: Date }
}, { timestamps: true, optimisticConcurrency: true });
correctiveActionSchema.index({ organizationId: 1, actionNumber: 1 }, { unique: true });
correctiveActionSchema.index({ organizationId: 1, assignedTo: 1, status: 1, dueAt: 1 });
correctiveActionSchema.index({ organizationId: 1, plantId: 1, dueAt: 1 });
correctiveActionSchema.index({ organizationId: 1, plantId: 1, createdAt: -1 });
correctiveActionSchema.index({ organizationId: 1, nonConformanceId: 1 });
export const CorrectiveAction = model("CorrectiveAction", correctiveActionSchema);
