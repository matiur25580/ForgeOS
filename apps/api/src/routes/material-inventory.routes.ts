import { Router } from "express";
import { omitUndefined } from "../utils/omit-undefined.js";
import { Types } from "mongoose";
import { authenticate, requireRoles } from "../middleware/auth.middleware.js";
import { Material } from "../models/material.model.js";
import { InventoryLot } from "../models/inventory-lot.model.js";
import { InventoryMovement } from "../models/inventory-movement.model.js";
import { Plant } from "../models/plant.model.js";
import { ProductionOrder } from "../models/production-order.model.js";
import { appendAuditEntry, withMongoTransaction } from "../services/audit-ledger.service.js";
import {
  createMaterialSchema,
  inventoryLotListSchema,
  inventoryLotParamsSchema,
  inventoryLotStatusSchema,
  inventoryMovementListSchema,
  inventoryTransactionSchema,
  materialListSchema,
  receiveInventorySchema,
  updateMaterialSchema
} from "./material-inventory.schemas.js";

export const materialRouter = Router();
export const inventoryRouter = Router();
materialRouter.use(authenticate);
inventoryRouter.use(authenticate);

const materialManagers = ["owner", "admin", "plant_manager"];
const stockManagers = ["owner", "admin", "plant_manager"];
const stockOperators = ["owner", "admin", "plant_manager", "production_supervisor"];
const specialRegexCharacters = ".+*?^$" + "{}()|[]\\";
const escapeRegex = (value: string): string => value.split("").map(character => specialRegexCharacters.includes(character) ? "\\" + character : character).join("");

materialRouter.get("/", async (req, res, next) => {
  try {
    const query = materialListSchema.parse(req.query);
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId };
    if (query.category) filter.category = query.category;
    if (query.status) filter.status = query.status;
    if (query.q) { const safeQuery = escapeRegex(query.q); filter.$or = [
      { materialCode: { $regex: safeQuery, $options: "i" } },
      { name: { $regex: safeQuery, $options: "i" } }
    ]; }
    const [materials, total] = await Promise.all([
      Material.find(filter).sort({ [query.sort]: query.order === "asc" ? 1 : -1, _id: 1 }).skip((query.page - 1) * query.limit).limit(query.limit).lean(),
      Material.countDocuments(filter)
    ]);
    res.json({ success: true, data: { materials, pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) } } });
  } catch (error) { next(error); }
});

materialRouter.post("/", requireRoles(...materialManagers), async (req, res, next) => {
  try {
    const input = createMaterialSchema.parse(req.body);
    const material = await withMongoTransaction(async session => {
      const [created] = await Material.create([{
        ...omitUndefined(input), organizationId: req.auth!.organizationId,
        createdBy: req.auth!.userId, updatedBy: req.auth!.userId
      }], { session });
      if (!created) throw new Error("Material creation returned no document.");
      await appendAuditEntry({
        organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId,
        action: "material.created", resourceType: "material", resourceId: String(created._id),
        requestId: req.requestId, metadata: { materialCode: created.materialCode, category: created.category }
      }, session);
      return created;
    });
    res.status(201).json({ success: true, data: { material } });
  } catch (error) { next(error); }
});

materialRouter.get("/:materialId", async (req, res, next) => {
  try {
    const material = await Material.findOne({ _id: req.params.materialId, organizationId: req.auth!.organizationId }).lean();
    if (!material) { res.status(404).json({ success: false, error: { code: "MATERIAL_NOT_FOUND", message: "The material was not found in this organization." } }); return; }
    const [lots, totals] = await Promise.all([
      InventoryLot.find({ organizationId: req.auth!.organizationId, materialId: material._id }).sort({ receivedAt: -1 }).limit(100).populate("plantId", "name code").lean(),
      InventoryLot.aggregate([
        { $match: { organizationId: new Types.ObjectId(req.auth!.organizationId), materialId: material._id } },
        { $group: { _id: null, onHand: { $sum: "$onHandQuantity" }, lots: { $sum: 1 } } }
      ])
    ]);
    res.json({ success: true, data: { material, lots, inventory: { onHand: totals[0]?.onHand ?? 0, lots: totals[0]?.lots ?? 0 } } });
  } catch (error) { next(error); }
});

materialRouter.patch("/:materialId", requireRoles(...materialManagers), async (req, res, next) => {
  try {
    const input = updateMaterialSchema.parse(req.body);
    const material = await withMongoTransaction(async session => {
      const current = await Material.findOne({ _id: req.params.materialId, organizationId: req.auth!.organizationId }).session(session);
      if (!current) return null;
      Object.assign(current, input, { updatedBy: req.auth!.userId });
      await current.save({ session });
      await appendAuditEntry({
        organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId,
        action: "material.updated", resourceType: "material", resourceId: String(current._id),
        requestId: req.requestId, metadata: { status: current.status, category: current.category }
      }, session);
      return current;
    });
    if (!material) { res.status(404).json({ success: false, error: { code: "MATERIAL_NOT_FOUND", message: "The material was not found in this organization." } }); return; }
    res.json({ success: true, data: { material } });
  } catch (error) { next(error); }
});

inventoryRouter.get("/lots", async (req, res, next) => {
  try {
    const query = inventoryLotListSchema.parse(req.query);
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId };
    if (query.plantId) filter.plantId = query.plantId;
    if (query.materialId) filter.materialId = query.materialId;
    if (query.status) filter.status = query.status;
    if (query.q) { const safeQuery = escapeRegex(query.q); filter.$or = [{ lotCode: { $regex: safeQuery, $options: "i" } }, { supplierLotCode: { $regex: safeQuery, $options: "i" } }]; }
    const [lots, total] = await Promise.all([
      InventoryLot.find(filter).populate("materialId", "materialCode name unitOfMeasure category").populate("plantId", "code name").sort({ [query.sort]: query.order === "asc" ? 1 : -1, _id: 1 }).skip((query.page - 1) * query.limit).limit(query.limit).lean(),
      InventoryLot.countDocuments(filter)
    ]);
    const visibleLots = lots.map(lot => ({ ...lot, displayStatus: lot.expiryDate && new Date(lot.expiryDate).getTime() < Date.now() && lot.status === "active" ? "expired" : lot.status }));
    res.json({ success: true, data: { lots: visibleLots, pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) } } });
  } catch (error) { next(error); }
});

inventoryRouter.post("/receipts", requireRoles(...stockManagers), async (req, res, next) => {
  try {
    const input = receiveInventorySchema.parse(req.body);
    const result = await withMongoTransaction(async session => {
      // Execute transaction-bound MongoDB operations sequentially; parallel operations
      // on one ClientSession are unsupported and can abort the transaction.
      const plant = await Plant.findOne({
        _id: new Types.ObjectId(input.plantId), organizationId: req.auth!.organizationId, status: "active"
      }).session(session).lean();
      const material = await Material.findOne({
        _id: new Types.ObjectId(input.materialId), organizationId: req.auth!.organizationId, status: "active"
      }).session(session).lean();
      if (!plant || !material) return { unavailable: true as const };
      const [lot] = await InventoryLot.create(omitUndefined([{
        organizationId: req.auth!.organizationId, plantId: plant._id, materialId: material._id,
        lotCode: input.lotCode, supplierName: input.supplierName, supplierLotCode: input.supplierLotCode,
        expiryDate: input.expiryDate, receivedAt: new Date(), receivedQuantity: input.quantity,
        onHandQuantity: input.quantity, status: "active", createdBy: req.auth!.userId
      }]), { session });
      if (!lot) throw new Error("Inventory lot creation returned no document.");
      const [movement] = await InventoryMovement.create(omitUndefined([{
        organizationId: req.auth!.organizationId, plantId: plant._id, materialId: material._id,
        lotId: lot._id, actorUserId: req.auth!.userId, type: "receipt",
        quantityDelta: input.quantity, quantityAfter: input.quantity, reference: input.reference
      }]), { session });
      if (!movement) throw new Error("Inventory receipt movement creation returned no document.");
      await appendAuditEntry({
        organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId,
        action: "inventory.received", resourceType: "inventory_lot", resourceId: String(lot._id),
        requestId: req.requestId, metadata: { materialCode: material.materialCode, quantity: input.quantity }
      }, session);
      return { unavailable: false as const, lot, movement };
    });
    if (result.unavailable) { res.status(404).json({ success: false, error: { code: "INVENTORY_REFERENCE_NOT_FOUND", message: "An active plant and material in this organization are required." } }); return; }
    res.status(201).json({ success: true, data: result });
  } catch (error) { next(error); }
});

inventoryRouter.post("/lots/:lotId/transactions", requireRoles(...stockOperators), async (req, res, next) => {
  try {
    const { lotId } = inventoryLotParamsSchema.parse(req.params);
    const input = inventoryTransactionSchema.parse(req.body);
    if (input.type === "adjustment" && !materialManagers.includes(req.auth!.role)) { res.status(403).json({ success: false, error: { code: "INSUFFICIENT_PERMISSIONS", message: "Only owners, admins and plant managers may adjust stock." } }); return; }
    const result = await withMongoTransaction(async session => {
      const lot = await InventoryLot.findOne({ _id: new Types.ObjectId(lotId), organizationId: req.auth!.organizationId }).session(session);
      if (!lot) return { kind: "not_found" as const };
      if (lot.status === "blocked" || (lot.expiryDate && lot.expiryDate.getTime() < Date.now())) return { kind: "unavailable" as const };
      let type: "issue" | "adjustment_in" | "adjustment_out";
      let delta: number;
      if (input.type === "issue") {
        if (input.productionOrderId) {
          const order = await ProductionOrder.findOne({
            _id: new Types.ObjectId(input.productionOrderId), organizationId: req.auth!.organizationId,
            plantId: lot.plantId, status: { $in: ["released", "in_progress"] }
          }).session(session).select("_id").lean();
          if (!order) return { kind: "order_not_found" as const };
        }
        type = "issue";
        delta = -input.quantity;
      } else {
        type = input.direction === "increase" ? "adjustment_in" : "adjustment_out";
        delta = input.direction === "increase" ? input.quantity : -input.quantity;
      }
      const nextQuantity = lot.onHandQuantity + delta;
      if (nextQuantity < 0) return { kind: "insufficient" as const };
      lot.onHandQuantity = nextQuantity;
      if (nextQuantity === 0) lot.status = "depleted";
      else if (lot.status === "depleted") lot.status = "active";
      await lot.save({ session });
      const [movement] = await InventoryMovement.create(omitUndefined([{
        organizationId: req.auth!.organizationId, plantId: lot.plantId, materialId: lot.materialId,
        lotId: lot._id, ...(input.type === "issue" && input.productionOrderId ? { productionOrderId: input.productionOrderId } : {}),
        actorUserId: req.auth!.userId, type, quantityDelta: delta, quantityAfter: nextQuantity,
        reason: input.reason, reference: input.reference
      }]), { session });
      if (!movement) throw new Error("Inventory movement creation returned no document.");
      await appendAuditEntry({
        organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId,
        action: input.type === "issue" ? "inventory.issued" : "inventory.adjusted",
        resourceType: "inventory_lot", resourceId: String(lot._id), requestId: req.requestId,
        metadata: { movementType: type, quantityDelta: delta, quantityAfter: nextQuantity }
      }, session);
      return { kind: "success" as const, lot, movement };
    });
    if (result.kind === "not_found") { res.status(404).json({ success: false, error: { code: "INVENTORY_LOT_NOT_FOUND", message: "The inventory lot was not found in this organization." } }); return; }
    if (result.kind === "unavailable") { res.status(409).json({ success: false, error: { code: "INVENTORY_LOT_UNAVAILABLE", message: "Blocked or expired lots cannot be issued or adjusted." } }); return; }
    if (result.kind === "order_not_found") { res.status(400).json({ success: false, error: { code: "PRODUCTION_ORDER_NOT_AVAILABLE", message: "The production order must be active and belong to this organization and plant." } }); return; }
    if (result.kind === "insufficient") { res.status(409).json({ success: false, error: { code: "INSUFFICIENT_STOCK", message: "The transaction would make lot stock negative." } }); return; }
    res.status(201).json({ success: true, data: result });
  } catch (error) { next(error); }
});

inventoryRouter.get("/movements", async (req, res, next) => {
  try {
    const query = inventoryMovementListSchema.parse(req.query);
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId };
    if (query.plantId) filter.plantId = query.plantId;
    if (query.materialId) filter.materialId = query.materialId;
    if (query.lotId) filter.lotId = query.lotId;
    if (query.productionOrderId) filter.productionOrderId = query.productionOrderId;
    if (query.type) filter.type = query.type;
    const [movements, total] = await Promise.all([
      InventoryMovement.find(filter).populate("materialId", "materialCode name unitOfMeasure").populate("lotId", "lotCode").populate("productionOrderId", "orderNumber").sort({ createdAt: -1, _id: -1 }).skip((query.page - 1) * query.limit).limit(query.limit).lean(),
      InventoryMovement.countDocuments(filter)
    ]);
    res.json({ success: true, data: { movements, pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) } } });
  } catch (error) { next(error); }
});

inventoryRouter.get("/summary", async (req, res, next) => {
  try {
    const rows = await InventoryLot.aggregate([
      { $match: { organizationId: new Types.ObjectId(req.auth!.organizationId), status: { $ne: "blocked" }, $or: [{ expiryDate: null }, { expiryDate: { $gt: new Date() } }] } },
      { $group: { _id: "$materialId", onHand: { $sum: "$onHandQuantity" }, lotCount: { $sum: 1 } } },
      { $project: { _id: 0, materialId: "$_id", onHand: 1, lotCount: 1 } }
    ]);
    res.json({ success: true, data: { inventory: rows } });
  } catch (error) { next(error); }
});

inventoryRouter.patch("/lots/:lotId/status", requireRoles(...stockManagers), async (req, res, next) => {
  try {
    const { lotId } = inventoryLotParamsSchema.parse(req.params);
    const { status } = inventoryLotStatusSchema.parse(req.body);
    const result = await withMongoTransaction(async session => {
      const lot = await InventoryLot.findOne({ _id: new Types.ObjectId(lotId), organizationId: req.auth!.organizationId }).session(session);
      if (!lot) return { kind: "not_found" as const };
      if (status === "active" && lot.expiryDate && lot.expiryDate.getTime() < Date.now()) return { kind: "expired" as const };
      lot.status = status === "active" && lot.onHandQuantity === 0 ? "depleted" : status;
      await lot.save({ session });
      await appendAuditEntry({
        organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId,
        action: "inventory_lot.status_changed", resourceType: "inventory_lot", resourceId: String(lot._id),
        requestId: req.requestId, metadata: { status: lot.status, onHandQuantity: lot.onHandQuantity }
      }, session);
      return { kind: "success" as const, lot };
    });
    if (result.kind === "not_found") { res.status(404).json({ success: false, error: { code: "INVENTORY_LOT_NOT_FOUND", message: "The inventory lot was not found in this organization." } }); return; }
    if (result.kind === "expired") { res.status(409).json({ success: false, error: { code: "EXPIRED_INVENTORY_LOT", message: "An expired lot cannot be reactivated." } }); return; }
    res.json({ success: true, data: { lot: result.lot } });
  } catch (error) { next(error); }
});
