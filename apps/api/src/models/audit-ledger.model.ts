import { Schema, model } from "mongoose";

const auditLedgerHeadSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, unique: true },
  sequence: { type: Number, required: true, min: 0, default: 0 },
  lastHash: { type: String, required: true, minlength: 64, maxlength: 64 }
}, { timestamps: true });
export const AuditLedgerHead = model("AuditLedgerHead", auditLedgerHeadSchema);

const auditLedgerEntrySchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, immutable: true },
  sequence: { type: Number, required: true, min: 1, immutable: true },
  actorUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  action: { type: String, required: true, trim: true, maxlength: 100, immutable: true },
  resourceType: { type: String, required: true, trim: true, maxlength: 80, immutable: true },
  resourceId: { type: String, required: true, trim: true, maxlength: 100, immutable: true },
  requestId: { type: String, trim: true, maxlength: 128, immutable: true },
  occurredAt: { type: Date, required: true, immutable: true },
  metadata: { type: Schema.Types.Mixed, default: {}, immutable: true },
  previousHash: { type: String, required: true, minlength: 64, maxlength: 64, immutable: true },
  hash: { type: String, required: true, minlength: 64, maxlength: 64, immutable: true }
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });
auditLedgerEntrySchema.index({ organizationId: 1, sequence: 1 }, { unique: true });
auditLedgerEntrySchema.index({ organizationId: 1, occurredAt: -1, sequence: -1 });

// Mongoose 9 middleware uses synchronous throws or returned promises; the
// legacy callback form is not part of the supported save-hook typing.
auditLedgerEntrySchema.pre("save", function () {
  if (!this.isNew) {
    throw new Error("Audit ledger entries are append-only.");
  }
});
for (const operation of ["updateOne", "updateMany", "findOneAndUpdate", "findOneAndDelete", "deleteOne", "deleteMany", "replaceOne"] as const) {
  auditLedgerEntrySchema.pre(operation, function () {
    throw new Error("Audit ledger entries are append-only.");
  });
}
export const AuditLedgerEntry = model("AuditLedgerEntry", auditLedgerEntrySchema);
