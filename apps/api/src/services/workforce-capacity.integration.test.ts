import assert from "node:assert/strict";
import { after, test } from "node:test";
import mongoose, { Types, type ClientSession } from "mongoose";
import { MaintenanceWorkOrder } from "../models/maintenance-work-order.model.js";
import { WorkforceProfile } from "../models/workforce-profile.model.js";
import { validateTechnicianCapacity } from "./workforce-capacity.service.js";

const integrationUri = process.env.FORGEOS_MONGODB_INTEGRATION_URI;
let connected = false;
after(async () => { if (connected) await mongoose.disconnect(); });

async function scenario(run: (input: { organizationId: Types.ObjectId; userId: Types.ObjectId; plantId: Types.ObjectId; startAt: Date; endAt: Date; session: ClientSession }) => Promise<void>) {
  if (!connected) {
    await mongoose.connect(integrationUri!, { dbName: "forgeos-workforce-test" });
    connected = true;
  }
  const organizationId = new Types.ObjectId(), userId = new Types.ObjectId(), plantId = new Types.ObjectId();
  const startAt = new Date("2026-12-01T09:00:00.000Z"), endAt = new Date("2026-12-01T11:00:00.000Z");
  await WorkforceProfile.create({ organizationId, userId, plantIds: [plantId], skills: ["mechanical_repair", "inspection"], weeklyCapacityMinutes: 2400, status: "active", updatedBy: userId });
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await run({ organizationId, userId, plantId, startAt, endAt, session });
    });
  } finally {
    await session.endSession();
    await MaintenanceWorkOrder.deleteMany({ organizationId });
    await WorkforceProfile.deleteMany({ organizationId });
  }
}

test("workforce capacity accepts an in-scope technician with matching skills and free weekly capacity", { skip: !integrationUri }, async () => {
  await scenario(async input => {
    const result = await validateTechnicianCapacity({ ...input, effortMinutes: 120, requiredSkills: ["mechanical_repair"], session: input.session });
    assert.deepEqual(result, { ok: true });
  });
});

test("workforce capacity rejects a technician assigned outside their plant or competency scope", { skip: !integrationUri }, async () => {
  await scenario(async input => {
    const plantMismatch = await validateTechnicianCapacity({ ...input, plantId: new Types.ObjectId(), effortMinutes: 120, requiredSkills: [], session: input.session });
    assert.equal(plantMismatch.ok, false);
    if (!plantMismatch.ok) assert.equal(plantMismatch.code, "TECHNICIAN_PLANT_SCOPE_MISMATCH");
    const skillMismatch = await validateTechnicianCapacity({ ...input, effortMinutes: 120, requiredSkills: ["high_voltage"], session: input.session });
    assert.equal(skillMismatch.ok, false);
    if (!skillMismatch.ok) assert.equal(skillMismatch.code, "TECHNICIAN_SKILL_MISMATCH");
  });
});

test("workforce capacity rejects overlapping assignments", { skip: !integrationUri }, async () => {
  await scenario(async input => {
    await MaintenanceWorkOrder.create([{
      organizationId: input.organizationId, plantId: input.plantId, assetId: new Types.ObjectId(),
      workOrderNumber: "WO-CAPACITY-1", title: "Existing maintenance", type: "preventive",
      priority: "normal", status: "assigned", requestedBy: input.userId, assignedTechnicianId: input.userId,
      scheduledWorkStartAt: input.startAt, scheduledWorkEndAt: input.endAt, estimatedEffortMinutes: 120
    }], { session: input.session });
    const result = await validateTechnicianCapacity({ ...input, startAt: new Date("2026-12-01T10:00:00.000Z"), endAt: new Date("2026-12-01T12:00:00.000Z"), effortMinutes: 120, requiredSkills: [], session: input.session });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "TECHNICIAN_TIME_CONFLICT");
  });
});

test("workforce capacity rejects weekly effort above the configured limit", { skip: !integrationUri }, async () => {
  await scenario(async input => {
    await MaintenanceWorkOrder.create([{
      organizationId: input.organizationId, plantId: input.plantId, assetId: new Types.ObjectId(),
      workOrderNumber: "WO-CAPACITY-2", title: "Existing maintenance", type: "preventive",
      priority: "normal", status: "assigned", requestedBy: input.userId, assignedTechnicianId: input.userId,
      scheduledWorkStartAt: input.startAt, scheduledWorkEndAt: input.endAt, estimatedEffortMinutes: 1800
    }], { session: input.session });
    const result = await validateTechnicianCapacity({ ...input, startAt: new Date("2026-12-03T09:00:00.000Z"), endAt: new Date("2026-12-03T11:00:00.000Z"), effortMinutes: 900, requiredSkills: [], session: input.session });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "TECHNICIAN_WEEKLY_CAPACITY_EXCEEDED");
  });
});
