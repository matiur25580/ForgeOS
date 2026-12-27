import { Router } from "express";
import { omitUndefined } from "../utils/omit-undefined.js";
import { escapeRegex } from "../utils/escape-regex.js";
import { appendAuditEntry, withMongoTransaction } from "../services/audit-ledger.service.js";
import { validateTechnicianCapacity } from "../services/workforce-capacity.service.js";
import { Types } from "mongoose";
import { authenticate, requireRoles } from "../middleware/auth.middleware.js";
import { Asset } from "../models/asset.model.js";
import { AssetEvent } from "../models/asset-event.model.js";
import { MaintenanceEvent } from "../models/maintenance-event.model.js";
import { MaintenanceWorkOrder } from "../models/maintenance-work-order.model.js";
import { ProductionSchedule } from "../models/production-schedule.model.js";
import { Membership } from "../models/membership.model.js";
import { Plant } from "../models/plant.model.js";
import { User } from "../models/user.model.js";
import { assignMaintenanceSchema, createMaintenanceWorkOrderSchema, downtimeStartSchema, maintenanceListSchema, maintenanceStatusSchema } from "./maintenance.schemas.js";

export const maintenanceRouter = Router();
maintenanceRouter.use(authenticate);
const managers = ["owner", "admin", "plant_manager", "maintenance_manager"];
const workers = [...managers, "maintenance_technician"];
const transitions: Record<string, string[]> = {
  requested: ["assigned", "cancelled"], assigned: ["in_progress", "cancelled"],
  in_progress: ["on_hold", "completed", "cancelled"], on_hold: ["in_progress", "cancelled"],
  completed: [], cancelled: []
};

async function activeTechnician(userId: string, organizationId: string) {
  return Membership.findOne({ userId, organizationId, status: "active", role: { $in: ["maintenance_technician", "maintenance_manager"] } }).select("_id").lean();
}

maintenanceRouter.get("/technicians", requireRoles(...managers), async (_req, res, next) => {
  try {
    const members = await Membership.find({ organizationId: _req.auth!.organizationId, status: "active", role: { $in: ["maintenance_technician", "maintenance_manager"] } }).select("userId role").lean();
    const users = await User.find({ _id: { $in: members.map(member => member.userId) }, status: "active" }).select("_id firstName lastName email").lean();
    const rolesByUser = new Map(members.map(member => [String(member.userId), member.role]));
    res.json({ success: true, data: { technicians: users.map(user => ({ id: String(user._id), firstName: user.firstName, lastName: user.lastName, email: user.email, role: rolesByUser.get(String(user._id)) })) } });
  } catch (error) { next(error); }
});

maintenanceRouter.get("/", async (req, res, next) => {
  try {
    const query = maintenanceListSchema.parse(req.query);
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId };
    if (query.plantId) filter.plantId = query.plantId;
    if (query.assetId) filter.assetId = query.assetId;
    if (query.status) filter.status = query.status;
    if (query.type) filter.type = query.type;
    if (query.priority) filter.priority = query.priority;
    if (query.assignedTechnicianId) filter.assignedTechnicianId = query.assignedTechnicianId;
    if (req.auth!.role === "maintenance_technician") filter.assignedTechnicianId = req.auth!.userId;
    if (query.q) filter.$or = [{ workOrderNumber: { $regex: escapeRegex(query.q), $options: "i" } }, { title: { $regex: escapeRegex(query.q), $options: "i" } }];
    const [workOrders, total] = await Promise.all([
      MaintenanceWorkOrder.find(filter).populate("plantId", "name code").populate("assetId", "assetCode name status criticality").populate("assignedTechnicianId", "firstName lastName email").sort({ [query.sort]: query.order === "asc" ? 1 : -1, _id: 1 }).skip((query.page - 1) * query.limit).limit(query.limit).lean(),
      MaintenanceWorkOrder.countDocuments(filter)
    ]);
    res.json({ success: true, data: { workOrders, pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) } } });
  } catch (error) { next(error); }
});

maintenanceRouter.post("/", requireRoles(...managers), async (req, res, next) => {
  try {
    const input = createMaintenanceWorkOrderSchema.parse(req.body);
    const [plant, asset] = await Promise.all([
      Plant.findOne({ _id: input.plantId, organizationId: req.auth!.organizationId, status: "active" }).select("_id").lean(),
      Asset.findOne({ _id: input.assetId, plantId: input.plantId, organizationId: req.auth!.organizationId }).select("_id status").lean()
    ]);
    if (!plant || !asset) { res.status(404).json({ success: false, error: { code: "PLANT_OR_ASSET_NOT_FOUND", message: "The plant and asset must both belong to this organization." } }); return; }
    if (["decommissioned", "commissioning"].includes(asset.status)) { res.status(409).json({ success: false, error: { code: "ASSET_NOT_MAINTAINABLE", message: "The asset is not in a maintainable lifecycle state." } }); return; }
    if (input.assignedTechnicianId && !await activeTechnician(input.assignedTechnicianId, req.auth!.organizationId)) { res.status(400).json({ success: false, error: { code: "TECHNICIAN_NOT_ELIGIBLE", message: "Assigned user must be an active maintenance technician or manager in this organization." } }); return; }
    if (input.plannedDowntimeStartAt && input.plannedDowntimeEndAt) {
      const organizationId = new Types.ObjectId(req.auth!.organizationId);
      const plantId = new Types.ObjectId(input.plantId);
      const assetId = new Types.ObjectId(input.assetId);
      const [maintenanceConflict, productionConflict] = await Promise.all([
        MaintenanceWorkOrder.findOne({
          organizationId, assetId,
          status: { $in: ["requested", "assigned", "in_progress", "on_hold"] },
          $or: [
            { plannedDowntimeStartAt: { $lt: input.plannedDowntimeEndAt }, plannedDowntimeEndAt: { $gt: input.plannedDowntimeStartAt } },
            { downtimeIntervals: { $elemMatch: { startedAt: { $lt: input.plannedDowntimeEndAt }, endedAt: { $exists: false } } } }
          ]
        }).select("workOrderNumber").lean(),
        ProductionSchedule.findOne({
          organizationId, plantId, assetId,
          status: { $in: ["planned", "published"] },
          scheduledStartAt: { $lt: input.plannedDowntimeEndAt }, scheduledEndAt: { $gt: input.plannedDowntimeStartAt }
        }).select("productionOrderId").populate("productionOrderId", "orderNumber").lean()
      ]);
      if (maintenanceConflict) { res.status(409).json({ success: false, error: { code: "MAINTENANCE_WINDOW_CONFLICT", message: "Another active maintenance work order already reserves this asset during the requested downtime window.", conflictingWorkOrder: maintenanceConflict.workOrderNumber } }); return; }
      if (productionConflict) { res.status(409).json({ success: false, error: { code: "PRODUCTION_SCHEDULE_CONFLICT", message: "An active production schedule already reserves this asset during the requested downtime window.", conflictingOrder: (productionConflict.productionOrderId as unknown as { orderNumber?: string })?.orderNumber } }); return; }
    }
    const result = await withMongoTransaction(async session => {
      if (input.assignedTechnicianId && input.scheduledWorkStartAt && input.scheduledWorkEndAt && input.estimatedEffortMinutes !== undefined) {
        const eligibleMember = await Membership.findOne({
          userId: input.assignedTechnicianId, organizationId: req.auth!.organizationId,
          status: "active", role: { $in: ["maintenance_technician", "maintenance_manager"] }
        }).session(session).select("_id").lean();
        if (!eligibleMember) return { capacityConflict: { code: "TECHNICIAN_NOT_ELIGIBLE", message: "Assigned user must remain an active maintenance technician or manager in this organization." } } as const;
        const capacity = await validateTechnicianCapacity({
          organizationId: req.auth!.organizationId, userId: input.assignedTechnicianId, plantId: input.plantId,
          startAt: input.scheduledWorkStartAt, endAt: input.scheduledWorkEndAt, effortMinutes: input.estimatedEffortMinutes,
          requiredSkills: input.requiredSkills, session
        });
        if (!capacity.ok) return { capacityConflict: capacity } as const;
      }
      // Recheck downtime and production reservations in the same transaction as
      // the write. The tenant audit-ledger head provides a shared write-conflict
      // point across scheduling and maintenance mutations.
      if (input.plannedDowntimeStartAt && input.plannedDowntimeEndAt) {
        // Re-materialize validated scalar dates and identifiers into concrete
        // BSON-safe values before they enter MongoDB query filters.
        const downtimeStart = new Date(input.plannedDowntimeStartAt.getTime());
        const downtimeEnd = new Date(input.plannedDowntimeEndAt.getTime());
        const organizationId = new Types.ObjectId(req.auth!.organizationId);
        const assetId = new Types.ObjectId(input.assetId);
        const plantId = new Types.ObjectId(input.plantId);
        const maintenanceConflict = await MaintenanceWorkOrder.findOne({
          organizationId, assetId,
          status: { $in: ["requested", "assigned", "in_progress", "on_hold"] },
          $or: [
            { plannedDowntimeStartAt: { $lt: downtimeEnd }, plannedDowntimeEndAt: { $gt: downtimeStart } },
            { downtimeIntervals: { $elemMatch: { startedAt: { $lt: downtimeEnd }, endedAt: { $exists: false } } } }
          ]
        }).session(session).select("workOrderNumber").lean();
        const productionConflict = await ProductionSchedule.findOne({
          organizationId, plantId, assetId,
          status: { $in: ["planned", "published"] },
          scheduledStartAt: { $lt: downtimeEnd }, scheduledEndAt: { $gt: downtimeStart }
        }).session(session).select("productionOrderId").populate("productionOrderId", "orderNumber").lean();
        if (maintenanceConflict) return { conflict: { code: "MAINTENANCE_WINDOW_CONFLICT", message: "Another active maintenance work order already reserves this asset during the requested downtime window.", conflictingWorkOrder: maintenanceConflict.workOrderNumber } } as const;
        if (productionConflict) return { conflict: { code: "PRODUCTION_SCHEDULE_CONFLICT", message: "An active production schedule already reserves this asset during the requested downtime window.", conflictingOrder: (productionConflict.productionOrderId as unknown as { orderNumber?: string })?.orderNumber } } as const;
      }
      const [created] = await MaintenanceWorkOrder.create([{
        ...omitUndefined(input), organizationId: req.auth!.organizationId, requestedBy: req.auth!.userId,
        ...(input.assignedTechnicianId ? { status: "assigned" as const, assignedAt: new Date() } : {})
      }], { session });
      if (!created) throw new Error("Maintenance work order creation returned no document.");
      await MaintenanceEvent.create([{
        organizationId: req.auth!.organizationId, workOrderId: created._id, assetId: created.assetId,
        actorUserId: req.auth!.userId, type: "work_order.created", toStatus: created.status,
        details: {
          workOrderNumber: created.workOrderNumber, type: created.type, priority: created.priority,
          ...(created.scheduledWorkStartAt ? { scheduledWorkStartAt: created.scheduledWorkStartAt.toISOString() } : {}),
          ...(created.scheduledWorkEndAt ? { scheduledWorkEndAt: created.scheduledWorkEndAt.toISOString() } : {}),
          ...(created.estimatedEffortMinutes !== undefined ? { estimatedEffortMinutes: created.estimatedEffortMinutes } : {}),
          requiredSkills: created.requiredSkills.join(","),
          ...(created.plannedDowntimeStartAt ? { plannedDowntimeStartAt: created.plannedDowntimeStartAt.toISOString() } : {}),
          ...(created.plannedDowntimeEndAt ? { plannedDowntimeEndAt: created.plannedDowntimeEndAt.toISOString() } : {})
        }
      }], { session });
      if (input.assignedTechnicianId) await MaintenanceEvent.create([{
        organizationId: req.auth!.organizationId, workOrderId: created._id, assetId: created.assetId,
        actorUserId: req.auth!.userId, type: "work_order.assigned", details: { assignedTechnicianId: input.assignedTechnicianId, estimatedEffortMinutes: created.estimatedEffortMinutes, requiredSkills: created.requiredSkills }
      }], { session });
      await appendAuditEntry({
        organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId,
        action: "maintenance_work_order.created", resourceType: "maintenance_work_order",
        resourceId: String(created._id), requestId: req.requestId,
        metadata: {
          assetId: String(created.assetId), type: created.type, priority: created.priority,
          ...(created.scheduledWorkStartAt ? { scheduledWorkStartAt: created.scheduledWorkStartAt.toISOString() } : {}),
          ...(created.scheduledWorkEndAt ? { scheduledWorkEndAt: created.scheduledWorkEndAt.toISOString() } : {}),
          ...(created.estimatedEffortMinutes !== undefined ? { estimatedEffortMinutes: created.estimatedEffortMinutes } : {}),
          requiredSkills: created.requiredSkills.join(","),
          ...(created.plannedDowntimeStartAt ? { plannedDowntimeStartAt: created.plannedDowntimeStartAt.toISOString() } : {}),
          ...(created.plannedDowntimeEndAt ? { plannedDowntimeEndAt: created.plannedDowntimeEndAt.toISOString() } : {})
        }
      }, session);
      return { workOrder: created } as const;
    });
    if ("conflict" in result) { res.status(409).json({ success: false, error: result.conflict }); return; }
    if ("capacityConflict" in result) { res.status(409).json({ success: false, error: result.capacityConflict }); return; }
    res.status(201).json({ success: true, data: { workOrder: result.workOrder } });
  } catch (error) { next(error); }
});

maintenanceRouter.get("/:workOrderId", async (req, res, next) => {
  try {
    const workOrderId = typeof req.params.workOrderId === "string" ? req.params.workOrderId : "";
    const workOrder = await MaintenanceWorkOrder.findOne({ _id: workOrderId, organizationId: req.auth!.organizationId }).populate("plantId", "name code").populate("assetId", "assetCode name status criticality").populate("assignedTechnicianId", "firstName lastName email").lean();
    if (!workOrder || (req.auth!.role === "maintenance_technician" && String(workOrder.assignedTechnicianId?._id ?? workOrder.assignedTechnicianId) !== req.auth!.userId)) { res.status(404).json({ success: false, error: { code: "WORK_ORDER_NOT_FOUND", message: "The work order was not found in this organization." } }); return; }
    const events = await MaintenanceEvent.find({ workOrderId, organizationId: req.auth!.organizationId }).sort({ createdAt: -1 }).limit(100).lean();
    res.json({ success: true, data: { workOrder, events } });
  } catch (error) { next(error); }
});

maintenanceRouter.patch("/:workOrderId/assign", requireRoles(...managers), async (req, res, next) => {
  try {
    const workOrderId = typeof req.params.workOrderId === "string" ? req.params.workOrderId : "";
    const { assignedTechnicianId } = assignMaintenanceSchema.parse(req.body);
    const result = await withMongoTransaction(async session => {
      const workOrder = await MaintenanceWorkOrder.findOne({ _id: workOrderId, organizationId: req.auth!.organizationId }).session(session);
      if (!workOrder) return { notFound: true } as const;
      if (!["requested", "assigned"].includes(workOrder.status)) return { conflict: { code: "ASSIGNMENT_LOCKED", message: "Assignments can only change before work starts." } } as const;
      if (!workOrder.scheduledWorkStartAt || !workOrder.scheduledWorkEndAt || workOrder.estimatedEffortMinutes == null) {
        return { conflict: { code: "WORK_WINDOW_REQUIRED", message: "Add a scheduled work window and estimated effort before assigning a technician." } } as const;
      }
      const member = await Membership.findOne({ userId: assignedTechnicianId, organizationId: req.auth!.organizationId, status: "active", role: { $in: ["maintenance_technician", "maintenance_manager"] } }).session(session).select("_id").lean();
      if (!member) return { conflict: { code: "TECHNICIAN_NOT_ELIGIBLE", message: "Assigned user must be an active maintenance technician or manager in this organization." } } as const;
      const capacity = await validateTechnicianCapacity({
        organizationId: req.auth!.organizationId, userId: assignedTechnicianId, plantId: workOrder.plantId,
        startAt: workOrder.scheduledWorkStartAt, endAt: workOrder.scheduledWorkEndAt,
        effortMinutes: workOrder.estimatedEffortMinutes, requiredSkills: workOrder.requiredSkills,
        excludeWorkOrderId: workOrder._id, session
      });
      if (!capacity.ok) return { conflict: capacity } as const;
      workOrder.assignedTechnicianId = new Types.ObjectId(assignedTechnicianId);
      workOrder.assignedAt = new Date();
      workOrder.status = "assigned";
      await workOrder.save({ session });
      await MaintenanceEvent.create([{
        organizationId: req.auth!.organizationId, workOrderId: workOrder._id, assetId: workOrder.assetId,
        actorUserId: req.auth!.userId, type: "work_order.assigned",
        details: { assignedTechnicianId, scheduledWorkStartAt: workOrder.scheduledWorkStartAt.toISOString(), scheduledWorkEndAt: workOrder.scheduledWorkEndAt.toISOString(), estimatedEffortMinutes: workOrder.estimatedEffortMinutes }
      }], { session });
      await appendAuditEntry({
        organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId,
        action: "maintenance_work_order.assigned", resourceType: "maintenance_work_order",
        resourceId: String(workOrder._id), requestId: req.requestId,
        metadata: { assignedTechnicianId, estimatedEffortMinutes: workOrder.estimatedEffortMinutes }
      }, session);
      return { workOrder } as const;
    });
    if ("notFound" in result) { res.status(404).json({ success: false, error: { code: "WORK_ORDER_NOT_FOUND", message: "The work order was not found in this organization." } }); return; }
    if ("conflict" in result) { res.status(409).json({ success: false, error: result.conflict }); return; }
    res.json({ success: true, data: { workOrder: result.workOrder } });
  } catch (error) { next(error); }
});

maintenanceRouter.patch("/:workOrderId/status", requireRoles(...workers), async (req, res, next) => {
  try {
    const workOrderId = typeof req.params.workOrderId === "string" ? req.params.workOrderId : "";
    const input = maintenanceStatusSchema.parse(req.body);
    const workOrder = await MaintenanceWorkOrder.findOne({ _id: workOrderId, organizationId: req.auth!.organizationId });
    if (!workOrder || (req.auth!.role === "maintenance_technician" && String(workOrder.assignedTechnicianId) !== req.auth!.userId)) { res.status(404).json({ success: false, error: { code: "WORK_ORDER_NOT_FOUND", message: "The work order was not found in this organization." } }); return; }
    const fromStatus = workOrder.status;
    if (!transitions[fromStatus]?.includes(input.status)) { res.status(409).json({ success: false, error: { code: "INVALID_WORK_ORDER_TRANSITION", message: `Cannot transition work order from ${fromStatus} to ${input.status}.` } }); return; }
    if (input.status === "in_progress" && !workOrder.assignedTechnicianId) { res.status(409).json({ success: false, error: { code: "ASSIGNEE_REQUIRED", message: "Assign a maintenance technician before starting work." } }); return; }
    if (input.status === "completed" && workOrder.downtimeIntervals.some(interval => interval.startedAt && !interval.endedAt)) { res.status(409).json({ success: false, error: { code: "DOWNTIME_STILL_OPEN", message: "End the active downtime interval before completing the work order." } }); return; }
    if (input.status === "in_progress") workOrder.startedAt ??= new Date();
    if (input.status === "completed") { workOrder.completedAt = new Date(); if (input.completionNotes !== undefined) workOrder.completionNotes = input.completionNotes; }
    await withMongoTransaction(async session => {
      workOrder.status = input.status;
      await workOrder.save({ session });
      await MaintenanceEvent.create([{ organizationId: req.auth!.organizationId, workOrderId: workOrder._id, assetId: workOrder.assetId, actorUserId: req.auth!.userId, type: input.status === "completed" ? "work_order.completed" : "work_order.status_changed", fromStatus, toStatus: input.status, details: input.completionNotes ? { completionNotes: input.completionNotes } : undefined }], { session });
      await appendAuditEntry({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId, action: "maintenance_work_order.status_changed", resourceType: "maintenance_work_order", resourceId: String(workOrder._id), requestId: req.requestId, metadata: { fromStatus, toStatus: input.status } }, session);
    });
    res.json({ success: true, data: { workOrder } });
  } catch (error) { next(error); }
});

maintenanceRouter.post("/:workOrderId/downtime/start", requireRoles(...workers), async (req, res, next) => {
  try {
    const workOrderId = typeof req.params.workOrderId === "string" ? req.params.workOrderId : "";
    const { reason } = downtimeStartSchema.parse(req.body);
    const workOrder = await MaintenanceWorkOrder.findOne({ _id: workOrderId, organizationId: req.auth!.organizationId });
    if (!workOrder || (req.auth!.role === "maintenance_technician" && String(workOrder.assignedTechnicianId) !== req.auth!.userId)) { res.status(404).json({ success: false, error: { code: "WORK_ORDER_NOT_FOUND", message: "The work order was not found in this organization." } }); return; }
    if (workOrder.status !== "in_progress" || workOrder.downtimeIntervals.some(interval => !interval.endedAt)) { res.status(409).json({ success: false, error: { code: "DOWNTIME_NOT_ALLOWED", message: "Downtime can start only during active work and one interval may be open at a time." } }); return; }
    const otherOpen = await MaintenanceWorkOrder.findOne({ organizationId: req.auth!.organizationId, assetId: workOrder.assetId, _id: { $ne: workOrder._id }, downtimeIntervals: { $elemMatch: { endedAt: { $exists: false } } } }).select("_id").lean();
    if (otherOpen) { res.status(409).json({ success: false, error: { code: "ASSET_DOWNTIME_ALREADY_OPEN", message: "Another work order already has an open downtime interval for this asset." } }); return; }
    const asset = await Asset.findOne({ _id: workOrder.assetId, organizationId: req.auth!.organizationId });
    if (!asset || !["operational", "standby"].includes(asset.status)) { res.status(409).json({ success: false, error: { code: "ASSET_STATE_CONFLICT", message: "Asset must be operational or on standby before downtime begins." } }); return; }
    workOrder.assetStatusBeforeDowntime = asset.status as "operational" | "standby";
    workOrder.downtimeIntervals.push({ startedAt: new Date(), reason });
    asset.status = "maintenance"; asset.updatedBy = new Types.ObjectId(req.auth!.userId);
    await withMongoTransaction(async session => {
      await workOrder.save({ session });
      await asset.save({ session });
      await MaintenanceEvent.create(omitUndefined([{
        organizationId: req.auth!.organizationId, workOrderId: workOrder._id, assetId: asset._id,
        actorUserId: req.auth!.userId, type: "downtime.started", details: { reason }
      }]), { session });
      await AssetEvent.create(omitUndefined([{
        organizationId: req.auth!.organizationId, assetId: asset._id, actorUserId: req.auth!.userId,
        type: "asset.status_changed", fromStatus: workOrder.assetStatusBeforeDowntime,
        toStatus: "maintenance", changes: ["maintenanceDowntimeStarted"]
      }]), { session });
      await appendAuditEntry({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId, action: "maintenance_downtime.started", resourceType: "maintenance_work_order", resourceId: String(workOrder._id), requestId: req.requestId, metadata: { assetId: String(asset._id), assetFromStatus: workOrder.assetStatusBeforeDowntime ?? "unknown", assetToStatus: "maintenance" } }, session);
    });
    res.json({ success: true, data: { workOrder, asset } });
  } catch (error) { next(error); }
});

maintenanceRouter.post("/:workOrderId/downtime/end", requireRoles(...workers), async (req, res, next) => {
  try {
    const workOrderId = typeof req.params.workOrderId === "string" ? req.params.workOrderId : "";
    const workOrder = await MaintenanceWorkOrder.findOne({ _id: workOrderId, organizationId: req.auth!.organizationId });
    if (!workOrder || (req.auth!.role === "maintenance_technician" && String(workOrder.assignedTechnicianId) !== req.auth!.userId)) { res.status(404).json({ success: false, error: { code: "WORK_ORDER_NOT_FOUND", message: "The work order was not found in this organization." } }); return; }
    const interval = workOrder.downtimeIntervals.find(item => !item.endedAt);
    if (!interval) { res.status(409).json({ success: false, error: { code: "NO_OPEN_DOWNTIME", message: "There is no active downtime interval to end." } }); return; }
    const endedAt = new Date();
    const durationMinutes = Math.max(0, Math.ceil((endedAt.getTime() - interval.startedAt.getTime()) / 60000));
    interval.endedAt = endedAt; interval.durationMinutes = durationMinutes;
    workOrder.totalDowntimeMinutes += durationMinutes;
    const asset = await Asset.findOne({ _id: workOrder.assetId, organizationId: req.auth!.organizationId });
    if (!asset) { res.status(404).json({ success: false, error: { code: "ASSET_NOT_FOUND", message: "The related asset no longer exists." } }); return; }
    const previous = workOrder.assetStatusBeforeDowntime ?? "operational";
    if (asset.status === "maintenance") asset.status = previous;
    workOrder.assetStatusBeforeDowntime = null;
    asset.updatedBy = new Types.ObjectId(req.auth!.userId);
    await withMongoTransaction(async session => {
      await workOrder.save({ session });
      await asset.save({ session });
      await MaintenanceEvent.create([{
        organizationId: req.auth!.organizationId, workOrderId: workOrder._id, assetId: asset._id,
        actorUserId: req.auth!.userId, type: "downtime.ended", details: { durationMinutes, endedAt }
      }], { session });
      await AssetEvent.create([{
        organizationId: req.auth!.organizationId, assetId: asset._id, actorUserId: req.auth!.userId,
        type: "asset.status_changed", fromStatus: "maintenance", toStatus: asset.status,
        changes: ["maintenanceDowntimeEnded"]
      }], { session });
      await appendAuditEntry({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId, action: "maintenance_downtime.ended", resourceType: "maintenance_work_order", resourceId: String(workOrder._id), requestId: req.requestId, metadata: { assetId: String(asset._id), durationMinutes, assetToStatus: asset.status } }, session);
    });
    res.json({ success: true, data: { workOrder, asset } });
  } catch (error) { next(error); }
});
