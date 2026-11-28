import { Schema, model } from "mongoose";

const auditCheckpointSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, immutable: true },
  sequence: { type: Number, required: true, min: 0, immutable: true },
  headHash: { type: String, required: true, minlength: 64, maxlength: 64, immutable: true },
  keyId: { type: String, required: true, maxlength: 80, immutable: true },
  algorithm: { type: String, required: true, enum: ["HMAC-SHA256"], immutable: true },
  signature: { type: String, required: true, minlength: 64, maxlength: 64, immutable: true },
  signedAt: { type: Date, required: true, immutable: true },
  externalReceiptId: { type: String, maxlength: 200 }
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });

auditCheckpointSchema.index({ organizationId: 1, sequence: -1 }, { unique: true });
export const AuditCheckpoint = model("AuditCheckpoint", auditCheckpointSchema);
