import type { ClientSession, Types } from "mongoose";
import { MaintenanceWorkOrder } from "../models/maintenance-work-order.model.js";
import { WorkforceProfile } from "../models/workforce-profile.model.js";

export type TechnicianCapacityInput = {
  organizationId: string | Types.ObjectId;
  userId: string | Types.ObjectId;
  plantId: string | Types.ObjectId;
  startAt: Date;
  endAt: Date;
  effortMinutes: number;
  requiredSkills: string[];
  excludeWorkOrderId?: string | Types.ObjectId;
  session: ClientSession;
};

export type TechnicianCapacityResult =
  | { ok: true }
  | { ok: false; code: string; message: string; details?: Record<string, unknown> };

export async function validateTechnicianCapacity(input: TechnicianCapacityInput): Promise<TechnicianCapacityResult> {
  if (input.startAt >= input.endAt || !Number.isInteger(input.effortMinutes) || input.effortMinutes < 15) {
    return { ok: false, code: "INVALID_WORK_WINDOW", message: "A valid scheduled work window and effort estimate are required." };
  }
  const profile = await WorkforceProfile.findOne({
    organizationId: input.organizationId, userId: input.userId, status: "active"
  }).session(input.session).lean();
  if (!profile) return { ok: false, code: "WORKFORCE_PROFILE_REQUIRED", message: "Configure an active workforce profile before assigning scheduled work." };
  if (!profile.plantIds.some(id => String(id) === String(input.plantId))) {
    return { ok: false, code: "TECHNICIAN_PLANT_SCOPE_MISMATCH", message: "The technician is not assigned to this plant in the workforce profile." };
  }
  const missingSkills = input.requiredSkills.filter(skill => !profile.skills.includes(skill));
  if (missingSkills.length) {
    return { ok: false, code: "TECHNICIAN_SKILL_MISMATCH", message: "The technician does not hold every required skill for this work order.", details: { missingSkills } };
  }

  const weekStart = new Date(input.startAt.getTime());
  const day = (weekStart.getUTCDay() + 6) % 7;
  weekStart.setUTCHours(0, 0, 0, 0);
  weekStart.setUTCDate(weekStart.getUTCDate() - day);
  const weekEnd = new Date(weekStart.getTime());
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);
  if (input.endAt > weekEnd) {
    return { ok: false, code: "WORK_WINDOW_CROSSES_CAPACITY_WEEK", message: "A scheduled technician work window must end within the same UTC capacity week." };
  }

  const baseFilter = {
    organizationId: input.organizationId, assignedTechnicianId: input.userId,
    status: { $in: ["assigned", "in_progress", "on_hold"] as const },
    ...(input.excludeWorkOrderId ? { _id: { $ne: input.excludeWorkOrderId } } : {})
  };
  const overlap = await MaintenanceWorkOrder.findOne({
    ...baseFilter,
    scheduledWorkStartAt: { $lt: input.endAt },
    scheduledWorkEndAt: { $gt: input.startAt }
  }).session(input.session).select("workOrderNumber scheduledWorkStartAt scheduledWorkEndAt").lean();
  if (overlap) {
    return { ok: false, code: "TECHNICIAN_TIME_CONFLICT", message: "The technician already has an active assignment overlapping this work window.", details: { conflictingWorkOrder: overlap.workOrderNumber } };
  }

  const weeklyAssignments = await MaintenanceWorkOrder.find({
    ...baseFilter,
    scheduledWorkStartAt: { $gte: weekStart, $lt: weekEnd }
  }).session(input.session).select("estimatedEffortMinutes").lean();
  const committedMinutes = weeklyAssignments.reduce((sum, order) => sum + (order.estimatedEffortMinutes ?? 0), 0);
  if (committedMinutes + input.effortMinutes > profile.weeklyCapacityMinutes) {
    return {
      ok: false, code: "TECHNICIAN_WEEKLY_CAPACITY_EXCEEDED",
      message: "The assignment would exceed the technician's configured weekly capacity.",
      details: { weeklyCapacityMinutes: profile.weeklyCapacityMinutes, committedMinutes, requestedMinutes: input.effortMinutes }
    };
  }
  return { ok: true };
}
