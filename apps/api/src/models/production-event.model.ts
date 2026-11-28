import { Schema, model } from "mongoose";

const productionEventSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  productionOrderId: { type: Schema.Types.ObjectId, ref: "ProductionOrder", required: true, index: true },
  operationId: { type: Schema.Types.ObjectId },
  actorUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  type: { type: String, enum: ["order.created", "order.released", "order.cancelled", "order.started", "order.completed", "operation.started", "operation.completed", "output.reported"], required: true },
  fromStatus: { type: String },
  toStatus: { type: String },
  quantity: { good: { type: Number, min: 0 }, scrap: { type: Number, min: 0 } },
  details: { type: Schema.Types.Mixed }
}, { timestamps: { createdAt: true, updatedAt: false } });

productionEventSchema.index({ organizationId: 1, productionOrderId: 1, createdAt: -1 });
export const ProductionEvent = model("ProductionEvent", productionEventSchema);
