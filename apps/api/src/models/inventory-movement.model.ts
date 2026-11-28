import { Schema, model } from "mongoose";

export const INVENTORY_MOVEMENT_TYPES = ["receipt", "issue", "adjustment_in", "adjustment_out"] as const;

const inventoryMovementSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  plantId: { type: Schema.Types.ObjectId, ref: "Plant", required: true, index: true },
  materialId: { type: Schema.Types.ObjectId, ref: "Material", required: true, index: true },
  lotId: { type: Schema.Types.ObjectId, ref: "InventoryLot", required: true, index: true },
  productionOrderId: { type: Schema.Types.ObjectId, ref: "ProductionOrder" },
  actorUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  type: { type: String, enum: INVENTORY_MOVEMENT_TYPES, required: true },
  quantityDelta: { type: Number, required: true },
  quantityAfter: { type: Number, required: true, min: 0 },
  reason: { type: String, trim: true, maxlength: 500 },
  reference: { type: String, trim: true, maxlength: 120 }
}, { timestamps: { createdAt: true, updatedAt: false } });

inventoryMovementSchema.index({ organizationId: 1, lotId: 1, createdAt: -1 });
inventoryMovementSchema.index({ organizationId: 1, materialId: 1, plantId: 1, createdAt: -1 });
inventoryMovementSchema.index({ organizationId: 1, productionOrderId: 1, createdAt: -1 });

export const InventoryMovement = model("InventoryMovement", inventoryMovementSchema);
