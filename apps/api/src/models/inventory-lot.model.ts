import { Schema, model } from "mongoose";

export const INVENTORY_LOT_STATUSES = ["active", "depleted", "blocked"] as const;

const inventoryLotSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  plantId: { type: Schema.Types.ObjectId, ref: "Plant", required: true, index: true },
  materialId: { type: Schema.Types.ObjectId, ref: "Material", required: true, index: true },
  lotCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 64 },
  supplierName: { type: String, trim: true, maxlength: 140 },
  supplierLotCode: { type: String, trim: true, maxlength: 100 },
  receivedAt: { type: Date, required: true, default: Date.now },
  expiryDate: { type: Date },
  receivedQuantity: { type: Number, required: true, min: 0 },
  onHandQuantity: { type: Number, required: true, min: 0 },
  status: { type: String, enum: INVENTORY_LOT_STATUSES, default: "active", required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true }
}, { timestamps: true, optimisticConcurrency: true });

inventoryLotSchema.index({ organizationId: 1, plantId: 1, materialId: 1, lotCode: 1 }, { unique: true });
inventoryLotSchema.index({ organizationId: 1, plantId: 1, status: 1, expiryDate: 1 });
inventoryLotSchema.index({ organizationId: 1, materialId: 1, createdAt: -1 });

export const InventoryLot = model("InventoryLot", inventoryLotSchema);
