import { Router } from "express";
import { omitUndefined } from "../utils/omit-undefined.js";
import { appendAuditEntry, withMongoTransaction } from "../services/audit-ledger.service.js";
import { Types } from "mongoose";
import { authenticate, requireRoles } from "../middleware/auth.middleware.js";
import { Asset } from "../models/asset.model.js";
import { Membership } from "../models/membership.model.js";
import { Plant } from "../models/plant.model.js";
import { ProductionEvent } from "../models/production-event.model.js";
import { ProductionOrder } from "../models/production-order.model.js";
import { createProductionOrderSchema, operationOutputSchema, orderStatusSchema, productionOrderListSchema } from "./production.schemas.js";

export const productionRouter = Router();
productionRouter.use(authenticate);
const writers = ["owner", "admin", "plant_manager", "production_supervisor"];
const statusTransitions: Record<string, string[]> = { draft: ["released", "cancelled"], released: ["cancelled"], in_progress: ["cancelled"], completed: [], cancelled: [] };

productionRouter.get("/", async (req, res, next) => {
  try {
    const query = productionOrderListSchema.parse(req.query);
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId };
    if (query.plantId) filter.plantId = query.plantId;
    if (query.status) filter.status = query.status;
    if (query.priority) filter.priority = query.priority;
    if (query.q) filter.$or = [{ orderNumber: { $regex: query.q, $options: "i" } }, { skuCode: { $regex: query.q, $options: "i" } }, { skuName: { $regex: query.q, $options: "i" } }];
    const [orders, total] = await Promise.all([
      ProductionOrder.find(filter).populate("plantId", "name code").sort({ [query.sort]: query.order === "asc" ? 1 : -1, _id: 1 }).skip((query.page - 1) * query.limit).limit(query.limit).lean(),
      ProductionOrder.countDocuments(filter)
    ]);
    res.json({ success: true, data: { orders, pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) } } });
  } catch (error) { next(error); }
});

productionRouter.post("/", requireRoles(...writers), async (req, res, next) => {
  try {
    const input = createProductionOrderSchema.parse(req.body);
    const plant = await Plant.findOne({ _id: input.plantId, organizationId: req.auth!.organizationId, status: "active" }).lean();
    if (!plant) { res.status(404).json({ success: false, error: { code: "PLANT_NOT_FOUND", message: "An active plant in this organization is required." } }); return; }
    for (const step of input.routing) {
      if (step.productionLineCode && !plant.productionLines.some(line => line.code === step.productionLineCode)) { res.status(400).json({ success: false, error: { code: "PRODUCTION_LINE_NOT_FOUND", message: `Production line ${step.productionLineCode} is not part of this plant.` } }); return; }
      if (step.workCellCode && !plant.productionLines.some(line => line.workCells.some(cell => cell.code === step.workCellCode))) { res.status(400).json({ success: false, error: { code: "WORK_CELL_NOT_FOUND", message: `Work cell ${step.workCellCode} is not part of this plant.` } }); return; }
      if (step.assetId) {
        const asset = await Asset.findOne({ _id: step.assetId, organizationId: req.auth!.organizationId, plantId: plant._id, status: "operational" }).select("_id").lean();
        if (!asset) { res.status(400).json({ success: false, error: { code: "ASSET_NOT_AVAILABLE", message: "Each assigned asset must be operational and belong to this plant." } }); return; }
      }
      if (step.assignedOperatorId) {
        const member = await Membership.findOne({ userId: step.assignedOperatorId, organizationId: req.auth!.organizationId, status: "active" }).select("_id").lean();
        if (!member) { res.status(400).json({ success: false, error: { code: "OPERATOR_NOT_IN_TENANT", message: "Assigned operators must be active members of this organization." } }); return; }
      }
    }
    const order = await withMongoTransaction(async session => {
      const [created] = await ProductionOrder.create([{
        ...omitUndefined(input), organizationId: req.auth!.organizationId, createdBy: req.auth!.userId, updatedBy: req.auth!.userId,
        routing: input.routing.map((step, index) => ({ ...omitUndefined(step), status: index === 0 ? ("ready" as const) : ("pending" as const) }))
      }], { session });
      if (!created) throw new Error("Production order creation returned no document.");
      await ProductionEvent.create([{ organizationId: req.auth!.organizationId, productionOrderId: created._id, actorUserId: req.auth!.userId, type: "order.created", toStatus: "draft", details: { orderNumber: created.orderNumber, plannedQuantity: created.plannedQuantity, skuCode: created.skuCode } }], { session });
      await appendAuditEntry({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId, action: "production_order.created", resourceType: "production_order", resourceId: String(created._id), requestId: req.requestId, metadata: { status: "draft", plannedQuantity: created.plannedQuantity } }, session);
      return created;
    });
    res.status(201).json({ success: true, data: { order } });
  } catch (error) { next(error); }
});

productionRouter.get("/:orderId", async (req, res, next) => {
  try {
    const order = await ProductionOrder.findOne({ _id: req.params.orderId, organizationId: req.auth!.organizationId }).populate("plantId", "name code").populate("routing.assetId", "assetCode name").populate("routing.assignedOperatorId", "firstName lastName email").lean();
    if (!order) { res.status(404).json({ success: false, error: { code: "PRODUCTION_ORDER_NOT_FOUND", message: "The production order was not found in this organization." } }); return; }
    const events = await ProductionEvent.find({ productionOrderId: order._id, organizationId: req.auth!.organizationId }).sort({ createdAt: -1 }).limit(100).lean();
    res.json({ success: true, data: { order, events } });
  } catch (error) { next(error); }
});

productionRouter.patch("/:orderId/status", requireRoles(...writers), async (req, res, next) => {
  try {
    const { status } = orderStatusSchema.parse(req.body);
    const order = await ProductionOrder.findOne({ _id: req.params.orderId, organizationId: req.auth!.organizationId });
    if (!order) { res.status(404).json({ success: false, error: { code: "PRODUCTION_ORDER_NOT_FOUND", message: "The production order was not found in this organization." } }); return; }
    const fromStatus = order.status;
    if (!statusTransitions[fromStatus]?.includes(status)) { res.status(409).json({ success: false, error: { code: "INVALID_ORDER_TRANSITION", message: `Cannot transition a production order from ${fromStatus} to ${status}.` } }); return; }
    if (status === "released") { order.releasedAt = new Date(); }
    if (status === "cancelled" && order.routing.some(step => step.status === "in_progress")) { res.status(409).json({ success: false, error: { code: "ACTIVE_OPERATION", message: "An order with an active operation cannot be cancelled." } }); return; }
    await withMongoTransaction(async session => {
      order.status = status; order.updatedBy = new Types.ObjectId(req.auth!.userId);
      await order.save({ session });
      await ProductionEvent.create([{ organizationId: req.auth!.organizationId, productionOrderId: order._id, actorUserId: req.auth!.userId, type: status === "released" ? "order.released" : "order.cancelled", fromStatus, toStatus: status }], { session });
      await appendAuditEntry({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId, action: "production_order.status_changed", resourceType: "production_order", resourceId: String(order._id), requestId: req.requestId, metadata: { fromStatus, toStatus: status } }, session);
    });
    res.json({ success: true, data: { order } });
  } catch (error) { next(error); }
});

productionRouter.patch("/:orderId/operations/:operationId/start", requireRoles(...writers), async (req, res, next) => {
  try {
    const operationId = typeof req.params.operationId === "string" ? req.params.operationId : "";
    const order = await ProductionOrder.findOne({ _id: req.params.orderId, organizationId: req.auth!.organizationId });
    if (!order) { res.status(404).json({ success: false, error: { code: "PRODUCTION_ORDER_NOT_FOUND", message: "The production order was not found in this organization." } }); return; }
    if (!["released", "in_progress"].includes(order.status)) { res.status(409).json({ success: false, error: { code: "ORDER_NOT_RELEASED", message: "Release the order before starting an operation." } }); return; }
    const step = order.routing.id(operationId);
    if (!step) { res.status(404).json({ success: false, error: { code: "OPERATION_NOT_FOUND", message: "The operation does not exist on this order." } }); return; }
    const index = order.routing.findIndex(item => String(item._id) === operationId);
    if (step.status !== "ready" || order.routing.slice(0, index).some(item => item.status !== "completed") || order.routing.some(item => item.status === "in_progress")) { res.status(409).json({ success: false, error: { code: "OPERATION_NOT_READY", message: "Only the next ready operation can be started." } }); return; }
    step.status = "in_progress"; step.startedAt = new Date(); order.status = "in_progress"; order.startedAt ??= new Date(); order.updatedBy = new Types.ObjectId(req.auth!.userId);
    await withMongoTransaction(async session => {
      await order.save({ session });
      await ProductionEvent.create([{ organizationId: req.auth!.organizationId, productionOrderId: order._id, operationId: step._id, actorUserId: req.auth!.userId, type: "operation.started", fromStatus: "ready", toStatus: "in_progress", details: { operationCode: step.code, workCellCode: step.workCellCode, shiftCode: step.shiftCode } }], { session });
      await appendAuditEntry({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId, action: "production_operation.started", resourceType: "production_order", resourceId: String(order._id), requestId: req.requestId, metadata: { operationCode: step.code, toStatus: "in_progress" } }, session);
    });
    res.json({ success: true, data: { order } });
  } catch (error) { next(error); }
});

productionRouter.patch("/:orderId/operations/:operationId/complete", requireRoles(...writers), async (req, res, next) => {
  try {
    const operationId = typeof req.params.operationId === "string" ? req.params.operationId : "";
    const output = operationOutputSchema.parse(req.body);
    const order = await ProductionOrder.findOne({ _id: req.params.orderId, organizationId: req.auth!.organizationId });
    if (!order) { res.status(404).json({ success: false, error: { code: "PRODUCTION_ORDER_NOT_FOUND", message: "The production order was not found in this organization." } }); return; }
    const step = order.routing.id(operationId);
    if (!step) { res.status(404).json({ success: false, error: { code: "OPERATION_NOT_FOUND", message: "The operation does not exist on this order." } }); return; }
    if (step.status !== "in_progress") { res.status(409).json({ success: false, error: { code: "OPERATION_NOT_ACTIVE", message: "Only an in-progress operation can be completed." } }); return; }
    if (output.goodQuantity + output.scrapQuantity > order.plannedQuantity) { res.status(400).json({ success: false, error: { code: "OUTPUT_EXCEEDS_PLAN", message: "Reported output cannot exceed the order's planned quantity." } }); return; }
    const index = order.routing.findIndex(item => String(item._id) === operationId);
    const finalOperation = index === order.routing.length - 1;
    step.actualGoodQuantity = output.goodQuantity; step.scrapQuantity = output.scrapQuantity; step.status = "completed"; step.completedAt = new Date(); step.completedBy = new Types.ObjectId(req.auth!.userId);
    if (finalOperation) {
      order.actualGoodQuantity = output.goodQuantity; order.scrapQuantity = output.scrapQuantity; order.status = "completed"; order.completedAt = new Date();
    } else {
      order.routing[index + 1]!.status = "ready";
    }
    order.updatedBy = new Types.ObjectId(req.auth!.userId);
    await withMongoTransaction(async session => {
      await order.save({ session });
      await ProductionEvent.create([
        { organizationId: req.auth!.organizationId, productionOrderId: order._id, operationId: step._id, actorUserId: req.auth!.userId, type: "output.reported", quantity: { good: output.goodQuantity, scrap: output.scrapQuantity }, details: output.note ? { note: output.note } : undefined },
        { organizationId: req.auth!.organizationId, productionOrderId: order._id, operationId: step._id, actorUserId: req.auth!.userId, type: finalOperation ? "order.completed" : "operation.completed", fromStatus: "in_progress", toStatus: "completed", details: { operationCode: step.code, nextOperationCode: order.routing[index + 1]?.code } }
      ], { session });
      await appendAuditEntry({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId, action: "production_operation.completed", resourceType: "production_order", resourceId: String(order._id), requestId: req.requestId, metadata: { operationCode: step.code, goodQuantity: output.goodQuantity, scrapQuantity: output.scrapQuantity, orderCompleted: finalOperation } }, session);
    });
    res.json({ success: true, data: { order } });
  } catch (error) { next(error); }
});
