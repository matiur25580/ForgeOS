import { Router } from "express";
import { omitUndefined } from "../utils/omit-undefined.js";
import { escapeRegex } from "../utils/escape-regex.js";
import { appendAuditEntry, withMongoTransaction } from "../services/audit-ledger.service.js";
import { Types } from "mongoose";
import { authenticate, requireRoles } from "../middleware/auth.middleware.js";
import { Asset } from "../models/asset.model.js";
import { CorrectiveAction } from "../models/corrective-action.model.js";
import { Membership } from "../models/membership.model.js";
import { NonConformance } from "../models/non-conformance.model.js";
import { Plant } from "../models/plant.model.js";
import { ProductionOrder } from "../models/production-order.model.js";
import { QualityInspection } from "../models/quality-inspection.model.js";
import { QualityPlan } from "../models/quality-plan.model.js";
import { createCorrectiveActionSchema, createInspectionSchema, createQualityPlanSchema, correctiveActionStatusSchema, dispositionSchema, inspectionListSchema, qualityListSchema, qualityPlanListSchema } from "./quality.schemas.js";

export const qualityRouter = Router();
qualityRouter.use(authenticate);
const managers = ["owner", "admin", "plant_manager", "quality_manager"];
const inspectors = [...managers, "quality_inspector"];
const pageData = (page: number, limit: number, total: number) => ({ page, limit, total, pages: Math.ceil(total / limit) });

qualityRouter.get("/plans", async (req, res, next) => {
  try {
    const q = qualityPlanListSchema.parse(req.query);
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId };
    if (q.plantId) filter.plantId = q.plantId;
    if (q.status) filter.status = q.status;
    if (q.appliesTo) filter.appliesTo = q.appliesTo;
    if (q.q) filter.$or = [{ planCode: { $regex: escapeRegex(q.q), $options: "i" } }, { name: { $regex: escapeRegex(q.q), $options: "i" } }];
    const [plans, total] = await Promise.all([
      QualityPlan.find(filter).sort({ updatedAt: -1, _id: 1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
      QualityPlan.countDocuments(filter)
    ]);
    res.json({ success: true, data: { plans, pagination: pageData(q.page, q.limit, total) } });
  } catch (error) { next(error); }
});

qualityRouter.post("/plans", requireRoles(...managers), async (req, res, next) => {
  try {
    const input = createQualityPlanSchema.parse(req.body);
    const plant = await Plant.findOne({ _id: input.plantId, organizationId: req.auth!.organizationId, status: "active" }).select("_id").lean();
    if (!plant) { res.status(404).json({ success: false, error: { code: "PLANT_NOT_FOUND", message: "An active plant in this organization is required." } }); return; }
    const plan = await withMongoTransaction(async session => {
      const [created] = await QualityPlan.create([{
        ...omitUndefined(input), organizationId: req.auth!.organizationId,
        createdBy: req.auth!.userId, updatedBy: req.auth!.userId
      }], { session });
      if (!created) throw new Error("Quality plan creation returned no document.");
      await appendAuditEntry({
        organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId,
        action: "quality_plan.created", resourceType: "quality_plan",
        resourceId: String(created._id), requestId: req.requestId,
        metadata: { planCode: created.planCode, appliesTo: created.appliesTo, version: created.version, status: created.status }
      }, session);
      return created;
    });
    res.status(201).json({ success: true, data: { plan } });
  } catch (error) { next(error); }
});

qualityRouter.get("/inspections", async (req, res, next) => {
  try {
    const q = inspectionListSchema.parse(req.query);
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId };
    if (q.plantId) filter.plantId = q.plantId;
    if (q.status) filter.status = q.status;
    if (q.productionOrderId) filter.productionOrderId = q.productionOrderId;
    if (q.q) filter.inspectionNumber = { $regex: escapeRegex(q.q), $options: "i" };
    const [inspections, total] = await Promise.all([
      QualityInspection.find(filter).populate("planId", "planCode name version").populate("productionOrderId", "orderNumber skuCode").sort({ createdAt: -1, _id: 1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
      QualityInspection.countDocuments(filter)
    ]);
    res.json({ success: true, data: { inspections, pagination: pageData(q.page, q.limit, total) } });
  } catch (error) { next(error); }
});

qualityRouter.post("/inspections", requireRoles(...inspectors), async (req, res, next) => {
  try {
    const input = createInspectionSchema.parse(req.body);
    const plan = await QualityPlan.findOne({ _id: input.planId, organizationId: req.auth!.organizationId, status: "active" }).lean();
    if (!plan) { res.status(404).json({ success: false, error: { code: "QUALITY_PLAN_NOT_FOUND", message: "An active quality plan in this organization is required." } }); return; }
    if (input.results.some(result => !plan.checks.some(check => check.code === result.checkCode))) { res.status(400).json({ success: false, error: { code: "UNKNOWN_QUALITY_CHECK", message: "Inspection results must reference checks from the selected plan." } }); return; }
    for (const result of input.results) {
      const check = plan.checks.find(item => item.code === result.checkCode)!;
      if ((check.minimum != null || check.maximum != null) && result.outcome !== "not_applicable") {
        if (result.observedValue === undefined) { res.status(400).json({ success: false, error: { code: "OBSERVED_VALUE_REQUIRED", message: "A numeric observed value is required for check " + check.code + "." } }); return; }
        const within = (check.minimum == null || result.observedValue >= check.minimum) && (check.maximum == null || result.observedValue <= check.maximum);
        if ((within && result.outcome !== "pass") || (!within && result.outcome !== "fail")) { res.status(400).json({ success: false, error: { code: "QUALITY_OUTCOME_MISMATCH", message: "Outcome for " + check.code + " must match its configured numeric limits." } }); return; }
      }
    }
    if (new Set(input.results.map(result => result.checkCode)).size !== input.results.length) { res.status(400).json({ success: false, error: { code: "DUPLICATE_QUALITY_RESULT", message: "Each plan check may appear only once in an inspection." } }); return; }
    const plant = await Plant.findOne({ _id: plan.plantId, organizationId: req.auth!.organizationId, status: "active" }).select("_id").lean();
    if (!plant) { res.status(409).json({ success: false, error: { code: "PLANT_INACTIVE", message: "The quality plan plant is not active." } }); return; }
    if (input.productionOrderId) {
      const order = await ProductionOrder.findOne({ _id: input.productionOrderId, organizationId: req.auth!.organizationId, plantId: plan.plantId }).select("_id").lean();
      if (!order || plan.appliesTo !== "production_order") { res.status(400).json({ success: false, error: { code: "PRODUCTION_ORDER_SCOPE_MISMATCH", message: "The production order must belong to this tenant and plan plant." } }); return; }
    }
    if (input.assetId) {
      const asset = await Asset.findOne({ _id: input.assetId, organizationId: req.auth!.organizationId, plantId: plan.plantId }).select("_id").lean();
      if (!asset || plan.appliesTo !== "asset") { res.status(400).json({ success: false, error: { code: "ASSET_SCOPE_MISMATCH", message: "The asset must belong to this tenant and plan plant." } }); return; }
    }
    if ((plan.appliesTo === "production_order" && !input.productionOrderId) || (plan.appliesTo === "asset" && !input.assetId) || (plan.appliesTo === "incoming_material" && !input.lotCode)) {
      res.status(400).json({ success: false, error: { code: "INSPECTION_SUBJECT_REQUIRED", message: "Provide the subject required by the quality plan." } }); return;
    }
    const resultCodes = new Set(input.results.map(result => result.checkCode));
    const missingRequired = plan.checks.filter(check => check.required && !resultCodes.has(check.code));
    if (missingRequired.length) { res.status(400).json({ success: false, error: { code: "REQUIRED_CHECKS_MISSING", message: "Every required plan check must be recorded before creating an inspection." } }); return; }
    const inspection = await withMongoTransaction(async session => {
      const [created] = await QualityInspection.create([{
        ...omitUndefined(input), organizationId: req.auth!.organizationId, plantId: plan.plantId,
        planVersion: plan.version, inspectedBy: req.auth!.userId
      }], { session });
      if (!created) throw new Error("Quality inspection creation returned no document.");
      await appendAuditEntry({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId, action: "quality_inspection.created", resourceType: "quality_inspection", resourceId: String(created._id), requestId: req.requestId, metadata: { status: "draft", resultCount: created.results.length, planVersion: plan.version } }, session);
      return created;
    });
    res.status(201).json({ success: true, data: { inspection } });
  } catch (error) { next(error); }
});

qualityRouter.patch("/inspections/:inspectionId/complete", requireRoles(...inspectors), async (req, res, next) => {
  try {
    if (Object.keys(req.body ?? {}).length) { res.status(400).json({ success: false, error: { code: "BODY_NOT_ALLOWED", message: "Inspection completion does not accept client-supplied fields." } }); return; }
    const inspection = await QualityInspection.findOne({ _id: req.params.inspectionId, organizationId: req.auth!.organizationId });
    if (!inspection) { res.status(404).json({ success: false, error: { code: "INSPECTION_NOT_FOUND", message: "Inspection not found in this organization." } }); return; }
    if (inspection.status !== "draft") { res.status(409).json({ success: false, error: { code: "INSPECTION_NOT_DRAFT", message: "Only draft inspections can be completed." } }); return; }
    const plan = await QualityPlan.findOne({ _id: inspection.planId, organizationId: req.auth!.organizationId }).lean();
    if (!plan) { res.status(409).json({ success: false, error: { code: "QUALITY_PLAN_MISSING", message: "The source quality plan is unavailable." } }); return; }
    const failed = inspection.results.filter(result => result.outcome === "fail");
    const completion = await withMongoTransaction(async session => {
      inspection.status = "completed"; inspection.overallOutcome = failed.length ? "fail" : "pass"; inspection.completedAt = new Date();
      await inspection.save({ session });
      const nonConformances: Array<{ _id: Types.ObjectId }> = [];
      for (const result of failed) {
        const check = plan.checks.find(item => item.code === result.checkCode);
        const [nc] = await NonConformance.create(omitUndefined([{
          organizationId: req.auth!.organizationId, plantId: inspection.plantId,
          inspectionId: inspection._id, productionOrderId: inspection.productionOrderId,
          assetId: inspection.assetId, ncNumber: `${inspection.inspectionNumber}-${result.checkCode}`.slice(0, 40),
          checkCode: result.checkCode, description: result.note || `Failed inspection check: ${check?.name ?? result.checkCode}`,
          severity: "major", raisedBy: req.auth!.userId
        }]), { session });
        if (nc) nonConformances.push(nc);
      }
      await appendAuditEntry({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId, action: "quality_inspection.completed", resourceType: "quality_inspection", resourceId: String(inspection._id), requestId: req.requestId, metadata: { overallOutcome: failed.length ? "fail" : "pass", nonConformanceCount: failed.length } }, session);
      return { inspection, nonConformances };
    });
    res.json({ success: true, data: completion });
  } catch (error) { next(error); }
});

qualityRouter.get("/non-conformances", async (req, res, next) => {
  try {
    const q = qualityListSchema.parse(req.query);
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId };
    if (q.plantId) filter.plantId = q.plantId;
    if (q.status) filter.status = q.status;
    if (q.severity) filter.severity = q.severity;
    if (q.q) filter.$or = [{ ncNumber: { $regex: escapeRegex(q.q), $options: "i" } }, { checkCode: { $regex: escapeRegex(q.q), $options: "i" } }];
    const [items, total] = await Promise.all([
      NonConformance.find(filter).populate("inspectionId", "inspectionNumber overallOutcome").sort({ createdAt: -1, _id: 1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
      NonConformance.countDocuments(filter)
    ]);
    res.json({ success: true, data: { nonConformances: items, pagination: pageData(q.page, q.limit, total) } });
  } catch (error) { next(error); }
});

qualityRouter.patch("/non-conformances/:ncId/disposition", requireRoles(...managers), async (req, res, next) => {
  try {
    const input = dispositionSchema.parse(req.body);
    const result = await withMongoTransaction(async session => {
      const nc = await NonConformance.findOne({ _id: req.params.ncId, organizationId: req.auth!.organizationId }).session(session);
      if (!nc) return { kind: "not_found" } as const;
      if (nc.status === "closed" || nc.status === "dispositioned") return { kind: "locked" } as const;
      const fromStatus = nc.status;
      nc.disposition = input.disposition; nc.dispositionNotes = input.dispositionNotes;
      nc.dispositionedBy = new Types.ObjectId(req.auth!.userId); nc.status = "dispositioned";
      await nc.save({ session });
      await appendAuditEntry({
        organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId,
        action: "non_conformance.dispositioned", resourceType: "non_conformance",
        resourceId: String(nc._id), requestId: req.requestId,
        metadata: { fromStatus, toStatus: "dispositioned", disposition: input.disposition }
      }, session);
      return { kind: "ok", nc } as const;
    });
    if (result.kind === "not_found") { res.status(404).json({ success: false, error: { code: "NON_CONFORMANCE_NOT_FOUND", message: "Non-conformance not found in this organization." } }); return; }
    if (result.kind === "locked") { res.status(409).json({ success: false, error: { code: "DISPOSITION_LOCKED", message: "This record already has a final disposition." } }); return; }
    res.json({ success: true, data: { nonConformance: result.nc } });
  } catch (error) { next(error); }
});

qualityRouter.patch("/non-conformances/:ncId/close", requireRoles(...managers), async (req, res, next) => {
  try {
    if (Object.keys(req.body ?? {}).length) { res.status(400).json({ success: false, error: { code: "BODY_NOT_ALLOWED", message: "Closing does not accept client-supplied fields." } }); return; }
    const result = await withMongoTransaction(async session => {
      const nc = await NonConformance.findOne({ _id: req.params.ncId, organizationId: req.auth!.organizationId }).session(session);
      if (!nc) return { kind: "not_found" } as const;
      if (nc.status !== "dispositioned") return { kind: "disposition_required", status: nc.status } as const;
      nc.status = "closed"; nc.closedAt = new Date();
      await nc.save({ session });
      await appendAuditEntry({
        organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId,
        action: "non_conformance.closed", resourceType: "non_conformance",
        resourceId: String(nc._id), requestId: req.requestId,
        metadata: { fromStatus: "dispositioned", toStatus: "closed" }
      }, session);
      return { kind: "ok", nc } as const;
    });
    if (result.kind === "not_found") { res.status(404).json({ success: false, error: { code: "NON_CONFORMANCE_NOT_FOUND", message: "Non-conformance not found in this organization." } }); return; }
    if (result.kind === "disposition_required") { res.status(409).json({ success: false, error: { code: "DISPOSITION_REQUIRED", message: "A disposition is required before closing a non-conformance." } }); return; }
    res.json({ success: true, data: { nonConformance: result.nc } });
  } catch (error) { next(error); }
});

qualityRouter.get("/corrective-actions", async (req, res, next) => {
  try {
    const q = qualityListSchema.parse(req.query);
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId };
    if (q.plantId) filter.plantId = q.plantId;
    if (q.status) filter.status = q.status;
    if (q.q) filter.$or = [{ actionNumber: { $regex: escapeRegex(q.q), $options: "i" } }, { title: { $regex: escapeRegex(q.q), $options: "i" } }];
    const [actions, total] = await Promise.all([
      CorrectiveAction.find(filter).populate("nonConformanceId", "ncNumber severity status").populate("assignedTo", "firstName lastName email").sort({ dueAt: 1, _id: 1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
      CorrectiveAction.countDocuments(filter)
    ]);
    res.json({ success: true, data: { correctiveActions: actions, pagination: pageData(q.page, q.limit, total) } });
  } catch (error) { next(error); }
});

qualityRouter.post("/corrective-actions", requireRoles(...managers), async (req, res, next) => {
  try {
    const input = createCorrectiveActionSchema.parse(req.body);
    const result = await withMongoTransaction(async session => {
      const nc = await NonConformance.findOne({
        _id: new Types.ObjectId(input.nonConformanceId), organizationId: new Types.ObjectId(req.auth!.organizationId), status: { $ne: "closed" }
      }).session(session).select("_id plantId").lean();
      if (!nc) return { kind: "nc_missing" } as const;
      const member = await Membership.findOne({
        userId: new Types.ObjectId(input.assignedTo), organizationId: new Types.ObjectId(req.auth!.organizationId), status: "active"
      }).session(session).select("_id").lean();
      if (!member) return { kind: "member_missing" } as const;
      const [created] = await CorrectiveAction.create([{
        ...omitUndefined(input), organizationId: req.auth!.organizationId,
        plantId: nc.plantId, createdBy: req.auth!.userId
      }], { session });
      if (!created) throw new Error("Corrective action creation returned no document.");
      await appendAuditEntry({
        organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId,
        action: "corrective_action.created", resourceType: "corrective_action",
        resourceId: String(created._id), requestId: req.requestId,
        metadata: { actionNumber: created.actionNumber, status: created.status }
      }, session);
      return { kind: "ok", action: created } as const;
    });
    if (result.kind === "nc_missing") { res.status(404).json({ success: false, error: { code: "NON_CONFORMANCE_NOT_FOUND", message: "An open non-conformance in this organization is required." } }); return; }
    if (result.kind === "member_missing") { res.status(400).json({ success: false, error: { code: "ASSIGNEE_NOT_IN_TENANT", message: "The action assignee must be an active member of this organization." } }); return; }
    res.status(201).json({ success: true, data: { correctiveAction: result.action } });
  } catch (error) { next(error); }
});

qualityRouter.patch("/corrective-actions/:actionId/status", requireRoles(...managers), async (req, res, next) => {
  try {
    const input = correctiveActionStatusSchema.parse(req.body);
    const result = await withMongoTransaction(async session => {
      const action = await CorrectiveAction.findOne({ _id: req.params.actionId, organizationId: req.auth!.organizationId }).session(session);
      if (!action) return { kind: "not_found" } as const;
      const fromStatus = action.status;
      const allowed: Record<string, string[]> = { open: ["in_progress", "cancelled"], in_progress: ["verification", "cancelled"], verification: ["in_progress", "completed"], completed: [], cancelled: [] };
      if (!allowed[action.status]?.includes(input.status)) return { kind: "invalid_transition", fromStatus } as const;
      if (input.status === "verification" && !input.verificationNotes) return { kind: "verification_notes_required" } as const;
      action.status = input.status; if (input.verificationNotes) action.verificationNotes = input.verificationNotes;
      if (input.status === "completed") action.completedAt = new Date();
      await action.save({ session });
      await appendAuditEntry({
        organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId,
        action: "corrective_action.status_changed", resourceType: "corrective_action",
        resourceId: String(action._id), requestId: req.requestId,
        metadata: { fromStatus, toStatus: input.status }
      }, session);
      return { kind: "ok", action } as const;
    });
    if (result.kind === "not_found") { res.status(404).json({ success: false, error: { code: "CORRECTIVE_ACTION_NOT_FOUND", message: "Corrective action not found in this organization." } }); return; }
    if (result.kind === "invalid_transition") { res.status(409).json({ success: false, error: { code: "INVALID_ACTION_TRANSITION", message: `Cannot transition corrective action from ${result.fromStatus} to ${input.status}.` } }); return; }
    if (result.kind === "verification_notes_required") { res.status(400).json({ success: false, error: { code: "VERIFICATION_NOTES_REQUIRED", message: "Verification notes are required before review." } }); return; }
    res.json({ success: true, data: { correctiveAction: result.action } });
  } catch (error) { next(error); }
});
