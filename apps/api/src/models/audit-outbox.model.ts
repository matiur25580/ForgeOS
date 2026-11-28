import { Schema, model } from "mongoose";

const auditOutboxSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, immutable: true },
  eventId: { type: String, required: true, unique: true, immutable: true },
  eventType: { type: String, required: true, enum: ["audit.entry.appended"], immutable: true },
  schemaVersion: { type: Number, required: true, default: 1, immutable: true },
  sequence: { type: Number, required: true, min: 1, immutable: true },
  payload: {
    auditHash: { type: String, required: true, minlength: 64, maxlength: 64, immutable: true },
    action: { type: String, required: true, maxlength: 100, immutable: true },
    resourceType: { type: String, required: true, maxlength: 80, immutable: true },
    resourceId: { type: String, required: true, maxlength: 100, immutable: true },
    actorUserId: { type: String, required: true, immutable: true },
    occurredAt: { type: Date, required: true, immutable: true }
  },
  status: { type: String, enum: ["pending", "in_flight", "delivered", "failed"], required: true, default: "pending" },
  attempts: { type: Number, required: true, default: 0, min: 0 },
  availableAt: { type: Date, required: true, default: Date.now },
  leaseUntil: { type: Date },
  leaseToken: { type: String },
  deliveredAt: { type: Date },
  receiptId: { type: String, maxlength: 200 },
  lastErrorCode: { type: String, maxlength: 80 }
}, { timestamps: true, versionKey: false });

auditOutboxSchema.index({ organizationId: 1, sequence: 1 }, { unique: true });
auditOutboxSchema.index({ status: 1, availableAt: 1, createdAt: 1 });
auditOutboxSchema.index({ status: 1, leaseUntil: 1 });
export const AuditOutbox = model("AuditOutbox", auditOutboxSchema);
