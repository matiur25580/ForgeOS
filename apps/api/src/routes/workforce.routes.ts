import { Router } from "express";
import { Types } from "mongoose";
import { authenticate, requireRoles } from "../middleware/auth.middleware.js";
import { Membership } from "../models/membership.model.js";
import { MaintenanceWorkOrder } from "../models/maintenance-work-order.model.js";
import { Plant } from "../models/plant.model.js";
import { User } from "../models/user.model.js";
import { WorkforceProfile } from "../models/workforce-profile.model.js";
import { appendAuditEntry, withMongoTransaction } from "../services/audit-ledger.service.js";
import { replaceWorkforceProfileSchema, technicianCapacityQuerySchema, workforceListSchema } from "./workforce.schemas.js";

export const workforceRouter = Router();
workforceRouter.use(authenticate);
const managers = ["owner", "admin", "plant_manager", "maintenance_manager"];
const technicianRoles = ["maintenance_technician", "maintenance_manager"];

workforceRouter.get("/", requireRoles(...managers), async (req, res, next) => {
  try {
    const query = workforceListSchema.parse(req.query);
    const membershipFilter: Record<string, unknown> = { organizationId: req.auth!.organizationId, status: "active", role: { $in: technicianRoles } };
    const members = await Membership.find(membershipFilter).select("userId role").lean();
    const memberIds = members.map(member => member.userId);
    const profileFilter: Record<string, unknown> = { organizationId: req.auth!.organizationId, userId: { $in: memberIds } };
    if (query.plantId) profileFilter.plantIds = new Types.ObjectId(query.plantId);
    if (query.status) profileFilter.status = query.status;
    if (query.skill) profileFilter.skills = query.skill;
    const profiles = await WorkforceProfile.find(profileFilter).sort({ updatedAt: -1, _id: 1 }).lean();
    const users = await User.find({
      _id: { $in: profiles.map(profile => profile.userId) }, status: "active",
      ...(query.q ? { $or: [{ firstName: { $regex: query.q, $options: "i" } }, { lastName: { $regex: query.q, $options: "i" } }, { email: { $regex: query.q, $options: "i" } }] } : {})
    }).select("_id firstName lastName email").lean();
    const userById = new Map(users.map(user => [String(user._id), user]));
    const roleById = new Map(members.map(member => [String(member.userId), member.role]));
    const workforce = profiles.flatMap(profile => {
      const user = userById.get(String(profile.userId));
      return user ? [{ id: String(user._id), firstName: user.firstName, lastName: user.lastName, email: user.email, role: roleById.get(String(user._id)), profile }] : [];
    });
    res.json({ success: true, data: { workforce, total: workforce.length } });
  } catch (error) { next(error); }
});

workforceRouter.put("/:userId", requireRoles(...managers), async (req, res, next) => {
  try {
    const userId = typeof req.params.userId === "string" ? req.params.userId : "";
    if (!Types.ObjectId.isValid(userId)) { res.status(400).json({ success: false, error: { code: "INVALID_USER_ID", message: "A valid userId is required." } }); return; }
    const input = replaceWorkforceProfileSchema.parse(req.body);
    const organizationId = new Types.ObjectId(req.auth!.organizationId);
    const member = await Membership.findOne({ organizationId, userId: new Types.ObjectId(userId), status: "active", role: { $in: technicianRoles } }).select("_id").lean();
    const user = await User.findOne({ _id: userId, status: "active" }).select("_id").lean();
    if (!member || !user) { res.status(404).json({ success: false, error: { code: "TECHNICIAN_NOT_FOUND", message: "An active maintenance technician or manager in this organization is required." } }); return; }
    const plantIds = input.plantIds.map(id => new Types.ObjectId(id));
    const plantCount = await Plant.countDocuments({ _id: { $in: plantIds }, organizationId, status: "active" });
    if (plantCount !== plantIds.length) { res.status(400).json({ success: false, error: { code: "INVALID_PLANT_SCOPE", message: "Every assigned plant must be active and belong to this organization." } }); return; }
    const result = await withMongoTransaction(async session => {
      const activeAssignments = await MaintenanceWorkOrder.find({
        organizationId, assignedTechnicianId: new Types.ObjectId(userId),
        status: { $in: ["assigned", "in_progress", "on_hold"] },
        scheduledWorkStartAt: { $exists: true }, estimatedEffortMinutes: { $exists: true }
      }).session(session).select("plantId scheduledWorkStartAt estimatedEffortMinutes requiredSkills workOrderNumber").lean();
      if (input.status === "inactive" && activeAssignments.length) return { conflict: { code: "WORKFORCE_HAS_ACTIVE_ASSIGNMENTS", message: "Complete or reassign active work before deactivating this workforce profile.", activeAssignmentCount: activeAssignments.length } } as const;
      const invalidPlantAssignment = activeAssignments.find(order => !plantIds.some(id => String(id) === String(order.plantId)));
      if (invalidPlantAssignment) return { conflict: { code: "WORKFORCE_PLANT_SCOPE_IN_USE", message: "Cannot remove a plant while the technician has active assignments there.", workOrderNumber: invalidPlantAssignment.workOrderNumber } } as const;
      const invalidSkillAssignment = activeAssignments.find(order => (order.requiredSkills ?? []).some(skill => !input.skills.includes(skill)));
      if (invalidSkillAssignment) return { conflict: { code: "WORKFORCE_SKILL_IN_USE", message: "Cannot remove a competency that is required by an active assignment.", workOrderNumber: invalidSkillAssignment.workOrderNumber } } as const;
      const weeklyTotals = new Map<number, number>();
      for (const order of activeAssignments) {
        if (!order.scheduledWorkStartAt) continue;
        const weekStart = new Date(order.scheduledWorkStartAt);
        const day = (weekStart.getUTCDay() + 6) % 7;
        weekStart.setUTCHours(0, 0, 0, 0);
        weekStart.setUTCDate(weekStart.getUTCDate() - day);
        const key = weekStart.getTime();
        weeklyTotals.set(key, (weeklyTotals.get(key) ?? 0) + (order.estimatedEffortMinutes ?? 0));
      }
      const overCapacity = [...weeklyTotals.entries()].find(([, minutes]) => minutes > input.weeklyCapacityMinutes);
      if (overCapacity) return { conflict: { code: "WORKFORCE_CAPACITY_BELOW_COMMITTED_LOAD", message: "The new weekly capacity is below already committed work.", committedMinutes: overCapacity[1], requestedCapacityMinutes: input.weeklyCapacityMinutes } } as const;
      const updated = await WorkforceProfile.findOneAndUpdate(
        { organizationId, userId: new Types.ObjectId(userId) },
        { $set: { ...input, plantIds, updatedBy: new Types.ObjectId(req.auth!.userId) } },
        { new: true, upsert: true, runValidators: true, session, setDefaultsOnInsert: true }
      );
      if (!updated) throw new Error("Workforce profile update returned no document.");
      await appendAuditEntry({
        organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId,
        action: "workforce_profile.upserted", resourceType: "workforce_profile", resourceId: userId,
        requestId: req.requestId, metadata: { plantIds: input.plantIds.join(","), skills: input.skills.join(","), weeklyCapacityMinutes: input.weeklyCapacityMinutes, status: input.status }
      }, session);
      return { profile: updated } as const;
    });
    if ("conflict" in result) { res.status(409).json({ success: false, error: result.conflict }); return; }
    res.json({ success: true, data: { profile: result.profile } });
  } catch (error) { next(error); }
});

workforceRouter.get("/:userId/capacity", requireRoles(...managers), async (req, res, next) => {
  try {
    const userId = typeof req.params.userId === "string" ? req.params.userId : "";
    if (!Types.ObjectId.isValid(userId)) { res.status(400).json({ success: false, error: { code: "INVALID_USER_ID", message: "A valid userId is required." } }); return; }
    const { from, to } = technicianCapacityQuerySchema.parse(req.query);
    const organizationId = new Types.ObjectId(req.auth!.organizationId);
    const profile = await WorkforceProfile.findOne({ organizationId, userId, status: "active" }).lean();
    if (!profile) { res.status(404).json({ success: false, error: { code: "WORKFORCE_PROFILE_NOT_FOUND", message: "An active workforce profile was not found." } }); return; }
    const workOrders = await MaintenanceWorkOrder.find({
      organizationId, assignedTechnicianId: new Types.ObjectId(userId),
      status: { $in: ["assigned", "in_progress", "on_hold"] },
      scheduledWorkStartAt: { $lt: to }, scheduledWorkEndAt: { $gt: from }
    }).select("workOrderNumber title status scheduledWorkStartAt scheduledWorkEndAt estimatedEffortMinutes requiredSkills").sort({ scheduledWorkStartAt: 1 }).lean();
    const scheduledMinutes = workOrders.reduce((sum, order) => sum + (order.estimatedEffortMinutes ?? 0), 0);
    const weekMilliseconds = 7 * 24 * 60 * 60 * 1000;
    let availableCapacity = 0;
    let capacityCursor = new Date(from.getTime());
    while (capacityCursor < to) {
      const weekStart = new Date(capacityCursor.getTime());
      const day = (weekStart.getUTCDay() + 6) % 7;
      weekStart.setUTCHours(0, 0, 0, 0);
      weekStart.setUTCDate(weekStart.getUTCDate() - day);
      const weekEnd = new Date(weekStart.getTime());
      weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);
      const segmentEnd = new Date(Math.min(to.getTime(), weekEnd.getTime()));
      availableCapacity += profile.weeklyCapacityMinutes * (segmentEnd.getTime() - capacityCursor.getTime()) / weekMilliseconds;
      capacityCursor = segmentEnd;
    }
    const availableCapacityMinutes = Math.floor(availableCapacity);
    const overlaps: Array<{ first: string; second: string }> = [];
    for (let firstIndex = 0; firstIndex < workOrders.length; firstIndex += 1) {
      const first = workOrders[firstIndex]!;
      for (let secondIndex = firstIndex + 1; secondIndex < workOrders.length; secondIndex += 1) {
        const second = workOrders[secondIndex]!;
        if (first.scheduledWorkEndAt && second.scheduledWorkStartAt && first.scheduledWorkEndAt > second.scheduledWorkStartAt) {
          overlaps.push({ first: first.workOrderNumber, second: second.workOrderNumber });
        }
      }
    }
    res.json({ success: true, data: {
      userId, window: { from, to }, weeklyCapacityMinutes: profile.weeklyCapacityMinutes,
      scheduledMinutes, availableCapacityMinutes, remainingCapacityMinutes: availableCapacityMinutes - scheduledMinutes,
      utilizationPercent: availableCapacityMinutes ? Math.round(scheduledMinutes / availableCapacityMinutes * 100) : 0,
      overCapacity: scheduledMinutes > availableCapacityMinutes, overlaps,
      assignments: workOrders
    } });
  } catch (error) { next(error); }
});
