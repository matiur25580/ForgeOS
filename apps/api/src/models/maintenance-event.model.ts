import { Schema, model } from "mongoose";

const maintenanceEventSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  workOrderId: { type: Schema.Types.ObjectId, ref: "MaintenanceWorkOrder", required: true, index: true },
  assetId: { type: Schema.Types.ObjectId, ref: "Asset", required: true, index: true },
  actorUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  type: { type: String, enum: ["work_order.created", "work_order.assigned", "work_order.status_changed", "downtime.started", "downtime.ended", "work_order.completed"], required: true },
  fromStatus: { type: String },
  toStatus: { type: String },
  details: { type: Schema.Types.Mixed }
}, { timestamps: { createdAt: true, updatedAt: false } });

maintenanceEventSchema.index({ organizationId: 1, workOrderId: 1, createdAt: -1 });
maintenanceEventSchema.index({ organizationId: 1, assetId: 1, createdAt: -1 });
export const MaintenanceEvent = model("MaintenanceEvent", maintenanceEventSchema);
