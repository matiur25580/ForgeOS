import { Router } from "express";
import { omitUndefined } from "../utils/omit-undefined.js";
import { Types, type ClientSession } from "mongoose";
import { authenticate, requireRoles } from "../middleware/auth.middleware.js";
import { Asset } from "../models/asset.model.js";
import { Plant } from "../models/plant.model.js";
import { ProductionOrder } from "../models/production-order.model.js";
import { ProductionSchedule } from "../models/production-schedule.model.js";
import { MaintenanceWorkOrder } from "../models/maintenance-work-order.model.js";
import { ShiftCalendar } from "../models/shift-calendar.model.js";
import { fitsShiftWindow } from "../services/shift-calendar.service.js";
import { appendAuditEntry, withMongoTransaction } from "../services/audit-ledger.service.js";
import { createProductionScheduleSchema, productionScheduleListSchema, productionScheduleStatusSchema, updateProductionScheduleSchema } from "./production-scheduling.schemas.js";

export const productionSchedulingRouter = Router();
productionSchedulingRouter.use(authenticate);
const writers = ["owner", "admin", "plant_manager", "production_supervisor"];

function endAt(start: Date, minutes: number): Date { return new Date(start.getTime() + minutes * 60_000); }

async function findResourceConflict(input: {
  organizationId: Types.ObjectId; plantId: Types.ObjectId; resourceType: "asset" | "work_cell";
  assetId?: Types.ObjectId; workCellCode?: string; start: Date; end: Date; excludeId?: Types.ObjectId; session?: ClientSession;
}) {
  const filter: Record<string, unknown> = {
    organizationId: input.organizationId, plantId: input.plantId,
    status: { $in: ["planned", "published"] },
    scheduledStartAt: { $lt: input.end }, scheduledEndAt: { $gt: input.start }
  };
  if (input.excludeId) filter._id = { $ne: input.excludeId };
  if (input.resourceType === "asset") filter.assetId = input.assetId;
  else filter.workCellCode = input.workCellCode;
  return ProductionSchedule.findOne(filter).session(input.session ?? null).populate("productionOrderId", "orderNumber").lean();
}

async function findMaintenanceWindowConflict(input: {
  organizationId: Types.ObjectId; assetId: Types.ObjectId; start: Date; end: Date; session?: ClientSession;
}) {
  return MaintenanceWorkOrder.findOne({
    organizationId: input.organizationId, assetId: input.assetId,
    status: { $in: ["requested", "assigned", "in_progress", "on_hold"] },
    $or: [
      { plannedDowntimeStartAt: { $lt: input.end }, plannedDowntimeEndAt: { $gt: input.start } },
      { downtimeIntervals: { $elemMatch: { startedAt: { $lt: input.end }, endedAt: { $exists: false } } } }
    ]
  }).session(input.session ?? null).select("workOrderNumber status plannedDowntimeStartAt plannedDowntimeEndAt").lean();
}

productionSchedulingRouter.get("/", async (req, res, next) => {
  try {
    const query = productionScheduleListSchema.parse(req.query);
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId };
    if (query.plantId) filter.plantId = new Types.ObjectId(query.plantId);
    if (query.status) filter.status = query.status;
    if (query.from || query.to) {
      filter.scheduledStartAt = { ...(query.from ? { $gte: query.from } : {}), ...(query.to ? { $lt: query.to } : {}) };
    }
    const [schedules, total] = await Promise.all([
      ProductionSchedule.find(filter).populate("plantId", "name code").populate("productionOrderId", "orderNumber skuCode skuName status").populate("assetId", "assetCode name").sort({ scheduledStartAt: 1, _id: 1 }).skip((query.page - 1) * query.limit).limit(query.limit).lean(),
      ProductionSchedule.countDocuments(filter)
    ]);
    res.json({ success: true, data: { schedules, pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) } } });
  } catch (error) { next(error); }
});

productionSchedulingRouter.post("/", requireRoles(...writers), async (req, res, next) => {
  try {
    const input = createProductionScheduleSchema.parse(req.body);
    const organizationId = new Types.ObjectId(req.auth!.organizationId);
    const plantId = new Types.ObjectId(input.plantId);
    const orderId = new Types.ObjectId(input.productionOrderId);
    const operationId = new Types.ObjectId(input.operationId);
    const plant = await Plant.findOne({ _id: plantId, organizationId, status: "active" }).lean();
    if (!plant) { res.status(404).json({ success: false, error: { code: "PLANT_NOT_FOUND", message: "An active plant in this organization is required." } }); return; }
    const scheduledEndAt = endAt(input.scheduledStartAt, input.durationMinutes);
    const calendar = await ShiftCalendar.findOne({ organizationId, plantId }).lean();
    if (calendar && !fitsShiftWindow(input.scheduledStartAt, scheduledEndAt, calendar)) {
      res.status(409).json({ success: false, error: { code: "SHIFT_WINDOW_CONFLICT", message: "The schedule must fit entirely within one configured plant shift window.", timezone: calendar.timezone } });
      return;
    }
    const order = await ProductionOrder.findOne({ _id: orderId, organizationId, plantId });
    if (!order) { res.status(404).json({ success: false, error: { code: "PRODUCTION_ORDER_NOT_FOUND", message: "The production order was not found in this plant." } }); return; }
    if (!["released", "in_progress"].includes(order.status)) { res.status(409).json({ success: false, error: { code: "ORDER_NOT_RELEASED", message: "Only released or in-progress orders can be scheduled." } }); return; }
    const operation = order.routing.id(operationId);
    if (!operation || ["completed", "blocked"].includes(operation.status)) { res.status(409).json({ success: false, error: { code: "OPERATION_NOT_SCHEDULABLE", message: "The operation does not exist or is not schedulable." } }); return; }
    let assetId: Types.ObjectId | undefined;
    if (input.resourceType === "asset") {
      assetId = new Types.ObjectId(input.assetId!);
      const asset = await Asset.findOne({ _id: assetId, organizationId, plantId, status: "operational" }).select("_id").lean();
      if (!asset) { res.status(400).json({ success: false, error: { code: "ASSET_NOT_AVAILABLE", message: "The selected asset must be operational and belong to this plant." } }); return; }
    } else {
      const exists = plant.productionLines.some(line => line.workCells.some(cell => cell.code === input.workCellCode));
      if (!exists) { res.status(400).json({ success: false, error: { code: "WORK_CELL_NOT_FOUND", message: "The selected work cell is not part of this plant." } }); return; }
    }
    const existing = await ProductionSchedule.findOne({ organizationId, productionOrderId: orderId, operationId });
    if (existing) { res.status(409).json({ success: false, error: { code: "OPERATION_ALREADY_SCHEDULED", message: "This operation already has a schedule. Update its existing schedule instead." } }); return; }
    if (assetId) {
      const maintenanceConflict = await findMaintenanceWindowConflict({ organizationId, assetId, start: input.scheduledStartAt, end: scheduledEndAt });
      if (maintenanceConflict) { res.status(409).json({ success: false, error: { code: "ASSET_MAINTENANCE_WINDOW_CONFLICT", message: "The asset has an active or planned maintenance window that overlaps this production schedule.", conflictingWorkOrder: maintenanceConflict.workOrderNumber } }); return; }
    }
    const conflict = await findResourceConflict({ organizationId, plantId, resourceType: input.resourceType, ...(assetId ? { assetId } : {}), ...(input.workCellCode ? { workCellCode: input.workCellCode } : {}), start: input.scheduledStartAt, end: scheduledEndAt });
    if (conflict) { res.status(409).json({ success: false, error: { code: "RESOURCE_SCHEDULE_CONFLICT", message: "The selected resource is already scheduled during this time window.", conflictingOrder: (conflict.productionOrderId as unknown as { orderNumber?: string })?.orderNumber } }); return; }
    const result = await withMongoTransaction(async session => {
      // Recheck every reservation inside the transaction. Audit-ledger head updates
      // serialize tenant mutations; a retried transaction therefore sees committed
      // reservations before it can create another overlapping reservation.
      if (assetId) {
        const maintenanceConflict = await findMaintenanceWindowConflict({ organizationId, assetId, start: input.scheduledStartAt, end: scheduledEndAt, session });
        if (maintenanceConflict) return { conflict: { code: "ASSET_MAINTENANCE_WINDOW_CONFLICT", message: "The asset has an active or planned maintenance window that overlaps this production schedule.", conflictingWorkOrder: maintenanceConflict.workOrderNumber } } as const;
      }
      const conflict = await findResourceConflict({ organizationId, plantId, resourceType: input.resourceType, ...(assetId ? { assetId } : {}), ...(input.workCellCode ? { workCellCode: input.workCellCode } : {}), start: input.scheduledStartAt, end: scheduledEndAt, session });
      if (conflict) return { conflict: { code: "RESOURCE_SCHEDULE_CONFLICT", message: "The selected resource is already scheduled during this time window.", conflictingOrder: (conflict.productionOrderId as unknown as { orderNumber?: string })?.orderNumber } } as const;
      const duplicate = await ProductionSchedule.findOne({ organizationId, productionOrderId: orderId, operationId }).session(session).lean();
      if (duplicate) return { conflict: { code: "OPERATION_ALREADY_SCHEDULED", message: "This operation already has a schedule. Update its existing schedule instead." } } as const;
      const [created] = await ProductionSchedule.create(omitUndefined([{
        organizationId, plantId, productionOrderId: orderId, operationId, resourceType: input.resourceType,
        ...(assetId ? { assetId } : { workCellCode: input.workCellCode }),
        scheduledStartAt: input.scheduledStartAt, scheduledEndAt, durationMinutes: input.durationMinutes,
        ...(input.notes ? { notes: input.notes } : {}), createdBy: req.auth!.userId, updatedBy: req.auth!.userId
      }]), { session });
      if (!created) throw new Error("Production schedule creation returned no document.");
      await appendAuditEntry({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId, action: "production_schedule.created", resourceType: "production_schedule", resourceId: String(created._id), requestId: req.requestId, metadata: { productionOrderId: String(orderId), resourceType: input.resourceType, scheduledStartAt: input.scheduledStartAt.toISOString(), scheduledEndAt: scheduledEndAt.toISOString() } }, session);
      return { schedule: created } as const;
    });
    if ("conflict" in result) { res.status(409).json({ success: false, error: result.conflict }); return; }
    res.status(201).json({ success: true, data: { schedule: result.schedule } });
  } catch (error) { next(error); }
});

productionSchedulingRouter.patch("/:scheduleId", requireRoles(...writers), async (req, res, next) => {
  try {
    const rawScheduleId = typeof req.params.scheduleId === "string" ? req.params.scheduleId : "";
    if (!Types.ObjectId.isValid(rawScheduleId)) { res.status(400).json({ success: false, error: { code: "INVALID_SCHEDULE_ID", message: "A valid schedule identifier is required." } }); return; }
    const scheduleId = new Types.ObjectId(rawScheduleId);
    const input = updateProductionScheduleSchema.parse(req.body);
    const organizationId = new Types.ObjectId(req.auth!.organizationId);
    const schedule = await ProductionSchedule.findOne({ _id: scheduleId, organizationId });
    if (!schedule) { res.status(404).json({ success: false, error: { code: "SCHEDULE_NOT_FOUND", message: "The schedule was not found in this organization." } }); return; }
    if (schedule.status !== "planned") { res.status(409).json({ success: false, error: { code: "SCHEDULE_NOT_EDITABLE", message: "Only planned schedules can be rescheduled. Published schedules may only be cancelled." } }); return; }
    const nextEnd = endAt(input.scheduledStartAt, input.durationMinutes);
    const calendar = await ShiftCalendar.findOne({ organizationId, plantId: schedule.plantId }).lean();
    if (calendar && !fitsShiftWindow(input.scheduledStartAt, nextEnd, calendar)) {
      res.status(409).json({ success: false, error: { code: "SHIFT_WINDOW_CONFLICT", message: "The schedule must fit entirely within one configured plant shift window.", timezone: calendar.timezone } });
      return;
    }
    if (schedule.assetId) {
      const maintenanceConflict = await findMaintenanceWindowConflict({ organizationId, assetId: schedule.assetId, start: input.scheduledStartAt, end: nextEnd });
      if (maintenanceConflict) { res.status(409).json({ success: false, error: { code: "ASSET_MAINTENANCE_WINDOW_CONFLICT", message: "The asset has an active or planned maintenance window that overlaps this production schedule.", conflictingWorkOrder: maintenanceConflict.workOrderNumber } }); return; }
    }
    const conflict = await findResourceConflict({ organizationId, plantId: schedule.plantId, resourceType: schedule.resourceType, ...(schedule.assetId ? { assetId: schedule.assetId } : {}), ...(schedule.workCellCode ? { workCellCode: schedule.workCellCode } : {}), start: input.scheduledStartAt, end: nextEnd, excludeId: schedule._id });
    if (conflict) { res.status(409).json({ success: false, error: { code: "RESOURCE_SCHEDULE_CONFLICT", message: "The selected resource is already scheduled during this time window." } }); return; }
    const previous = { revision: schedule.revision, scheduledStartAt: schedule.scheduledStartAt, scheduledEndAt: schedule.scheduledEndAt, durationMinutes: schedule.durationMinutes, resourceType: schedule.resourceType, ...(schedule.assetId ? { assetId: schedule.assetId } : {}), ...(schedule.workCellCode ? { workCellCode: schedule.workCellCode } : {}), reason: input.reason, changedBy: new Types.ObjectId(req.auth!.userId), changedAt: new Date() };
    const result = await withMongoTransaction(async session => {
      if (schedule.assetId) {
        const maintenanceConflict = await findMaintenanceWindowConflict({ organizationId, assetId: schedule.assetId, start: input.scheduledStartAt, end: nextEnd, session });
        if (maintenanceConflict) return { conflict: { code: "ASSET_MAINTENANCE_WINDOW_CONFLICT", message: "The asset has an active or planned maintenance window that overlaps this production schedule.", conflictingWorkOrder: maintenanceConflict.workOrderNumber } } as const;
      }
      const conflict = await findResourceConflict({ organizationId, plantId: schedule.plantId, resourceType: schedule.resourceType, ...(schedule.assetId ? { assetId: schedule.assetId } : {}), ...(schedule.workCellCode ? { workCellCode: schedule.workCellCode } : {}), start: input.scheduledStartAt, end: nextEnd, excludeId: schedule._id, session });
      if (conflict) return { conflict: { code: "RESOURCE_SCHEDULE_CONFLICT", message: "The selected resource is already scheduled during this time window." } } as const;
      schedule.revisions.push(previous);
      schedule.revision += 1;
      schedule.scheduledStartAt = input.scheduledStartAt;
      schedule.scheduledEndAt = nextEnd;
      schedule.durationMinutes = input.durationMinutes;
      schedule.updatedBy = new Types.ObjectId(req.auth!.userId);
      await schedule.save({ session });
      await appendAuditEntry({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId, action: "production_schedule.rescheduled", resourceType: "production_schedule", resourceId: String(schedule._id), requestId: req.requestId, metadata: { revision: schedule.revision, reason: input.reason, scheduledStartAt: input.scheduledStartAt.toISOString(), scheduledEndAt: nextEnd.toISOString() } }, session);
      return { schedule } as const;
    });
    if ("conflict" in result) { res.status(409).json({ success: false, error: result.conflict }); return; }
    res.json({ success: true, data: { schedule: result.schedule } });
  } catch (error) { next(error); }
});

productionSchedulingRouter.patch("/:scheduleId/status", requireRoles(...writers), async (req, res, next) => {
  try {
    const scheduleId = new Types.ObjectId(typeof req.params.scheduleId === "string" ? req.params.scheduleId : "");
    const { status } = productionScheduleStatusSchema.parse(req.body);
    const organizationId = new Types.ObjectId(req.auth!.organizationId);
    const schedule = await ProductionSchedule.findOne({ _id: scheduleId, organizationId });
    if (!schedule) { res.status(404).json({ success: false, error: { code: "SCHEDULE_NOT_FOUND", message: "The schedule was not found in this organization." } }); return; }
    if (status === schedule.status || schedule.status === "cancelled" || (schedule.status === "published" && status !== "cancelled")) { res.status(409).json({ success: false, error: { code: "INVALID_SCHEDULE_TRANSITION", message: "Schedules can be published once or cancelled; cancelled schedules are terminal." } }); return; }
    await withMongoTransaction(async session => {
      schedule.status = status;
      schedule.updatedBy = new Types.ObjectId(req.auth!.userId);
      if (status === "published") schedule.publishedAt = new Date();
      if (status === "cancelled") schedule.cancelledAt = new Date();
      await schedule.save({ session });
      await appendAuditEntry({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId, action: "production_schedule.status_changed", resourceType: "production_schedule", resourceId: String(schedule._id), requestId: req.requestId, metadata: { status } }, session);
    });
    res.json({ success: true, data: { schedule } });
  } catch (error) { next(error); }
});
