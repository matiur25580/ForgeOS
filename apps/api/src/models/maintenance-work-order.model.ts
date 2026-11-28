import { Schema, model } from "mongoose";

export const MAINTENANCE_TYPES = ["preventive", "corrective", "inspection", "emergency"] as const;
export const MAINTENANCE_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export const MAINTENANCE_STATUSES = ["requested", "assigned", "in_progress", "on_hold", "completed", "cancelled"] as const;

const downtimeSchema = new Schema({
  startedAt: { type: Date, required: true },
  endedAt: { type: Date },
  durationMinutes: { type: Number, min: 0 },
  reason: { type: String, trim: true, maxlength: 300 }
}, { _id: true });

const maintenanceWorkOrderSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  plantId: { type: Schema.Types.ObjectId, ref: "Plant", required: true, index: true },
  assetId: { type: Schema.Types.ObjectId, ref: "Asset", required: true, index: true },
  workOrderNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
  title: { type: String, required: true, trim: true, maxlength: 140 },
  description: { type: String, trim: true, maxlength: 2000 },
  type: { type: String, enum: MAINTENANCE_TYPES, required: true },
  priority: { type: String, enum: MAINTENANCE_PRIORITIES, default: "normal", required: true },
  status: { type: String, enum: MAINTENANCE_STATUSES, default: "requested", required: true },
  requestedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  assignedTechnicianId: { type: Schema.Types.ObjectId, ref: "User" },
  assignedAt: { type: Date },
  dueAt: { type: Date },
  scheduledWorkStartAt: { type: Date },
  scheduledWorkEndAt: { type: Date },
  estimatedEffortMinutes: { type: Number, min: 15, max: 10080 },
  requiredSkills: { type: [String], default: [] },
  plannedDowntimeStartAt: { type: Date },
  plannedDowntimeEndAt: { type: Date },
  startedAt: { type: Date },
  completedAt: { type: Date },
  completionNotes: { type: String, trim: true, maxlength: 2000 },
  downtimeIntervals: { type: [downtimeSchema], default: [] },
  totalDowntimeMinutes: { type: Number, min: 0, default: 0, required: true },
  assetStatusBeforeDowntime: { type: String, enum: ["operational", "standby"] }
}, { timestamps: true, optimisticConcurrency: true });

maintenanceWorkOrderSchema.index({ organizationId: 1, workOrderNumber: 1 }, { unique: true });
maintenanceWorkOrderSchema.index({ organizationId: 1, plantId: 1, status: 1, priority: 1, dueAt: 1 });
maintenanceWorkOrderSchema.index({ organizationId: 1, plantId: 1, status: 1, createdAt: -1 });
maintenanceWorkOrderSchema.index({ organizationId: 1, plantId: 1, dueAt: 1 });
maintenanceWorkOrderSchema.index({ organizationId: 1, assetId: 1, createdAt: -1 });
maintenanceWorkOrderSchema.index({ organizationId: 1, assetId: 1, plannedDowntimeStartAt: 1, plannedDowntimeEndAt: 1, status: 1 });
maintenanceWorkOrderSchema.index({ organizationId: 1, assignedTechnicianId: 1, status: 1 });
maintenanceWorkOrderSchema.index({ organizationId: 1, assignedTechnicianId: 1, scheduledWorkStartAt: 1, scheduledWorkEndAt: 1, status: 1 });
export const MaintenanceWorkOrder = model("MaintenanceWorkOrder", maintenanceWorkOrderSchema);
