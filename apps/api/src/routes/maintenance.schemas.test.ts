import test from "node:test";
import assert from "node:assert/strict";
import { assignMaintenanceSchema, createMaintenanceWorkOrderSchema, downtimeStartSchema, maintenanceListSchema, maintenanceStatusSchema } from "./maintenance.schemas.js";

const valid = { plantId: "507f1f77bcf86cd799439011", assetId: "507f1f77bcf86cd799439012", workOrderNumber: "wo-2026-001", title: "Replace spindle bearing", type: "corrective", priority: "high" };

test("work order schema normalizes work order number and accepts valid asset/plant references", () => {
  const value = createMaintenanceWorkOrderSchema.parse(valid);
  assert.equal(value.workOrderNumber, "WO-2026-001");
  assert.equal(value.priority, "high");
});

test("work order schema rejects client-controlled tenant, status and audit fields", () => {
  assert.throws(() => createMaintenanceWorkOrderSchema.parse({ ...valid, organizationId: "507f1f77bcf86cd799439013" }));
  assert.throws(() => createMaintenanceWorkOrderSchema.parse({ ...valid, status: "completed" }));
  assert.throws(() => createMaintenanceWorkOrderSchema.parse({ ...valid, requestedBy: "507f1f77bcf86cd799439013" }));
});

test("assignment requires a valid member identifier", () => {
  assert.equal(assignMaintenanceSchema.parse({ assignedTechnicianId: "507f1f77bcf86cd799439012" }).assignedTechnicianId.length, 24);
  assert.throws(() => assignMaintenanceSchema.parse({ assignedTechnicianId: "not-an-id" }));
});

test("status transitions accept only known lifecycle states", () => {
  assert.equal(maintenanceStatusSchema.parse({ status: "completed", completionNotes: "Bearing replaced" }).status, "completed");
  assert.throws(() => maintenanceStatusSchema.parse({ status: "closed" }));
});

test("downtime reason is bounded and list pagination is capped", () => {
  assert.equal(downtimeStartSchema.parse({ reason: "Unplanned vibration" }).reason, "Unplanned vibration");
  assert.throws(() => downtimeStartSchema.parse({ reason: "x".repeat(301) }));
  assert.throws(() => maintenanceListSchema.parse({ limit: "500" }));
  assert.equal(maintenanceListSchema.parse({ page: "2" }).page, 2);
});

test("planned downtime requires a valid start/end pair", () => {
  const start = "2026-12-03T08:00:00.000Z";
  const end = "2026-12-03T12:00:00.000Z";
  const parsed = createMaintenanceWorkOrderSchema.parse({ ...valid, plannedDowntimeStartAt: start, plannedDowntimeEndAt: end });
  assert.equal(parsed.plannedDowntimeStartAt?.toISOString(), start);
  assert.equal(parsed.plannedDowntimeEndAt?.toISOString(), end);
  assert.throws(() => createMaintenanceWorkOrderSchema.parse({ ...valid, plannedDowntimeStartAt: start }));
  assert.throws(() => createMaintenanceWorkOrderSchema.parse({ ...valid, plannedDowntimeStartAt: end, plannedDowntimeEndAt: start }));
});

test("technician assignment requires a scheduled work window and estimated effort", () => {
  const assigned = "507f1f77bcf86cd799439099";
  assert.throws(() => createMaintenanceWorkOrderSchema.parse({ ...valid, assignedTechnicianId: assigned }));
  const start = "2026-12-03T08:00:00.000Z";
  const end = "2026-12-03T10:00:00.000Z";
  const parsed = createMaintenanceWorkOrderSchema.parse({
    ...valid, assignedTechnicianId: assigned, scheduledWorkStartAt: start,
    scheduledWorkEndAt: end, estimatedEffortMinutes: 90, requiredSkills: ["Mechanical Repair"]
  });
  assert.equal(parsed.requiredSkills[0], "mechanical_repair");
  assert.equal(parsed.estimatedEffortMinutes, 90);
  assert.throws(() => createMaintenanceWorkOrderSchema.parse({
    ...valid, scheduledWorkStartAt: start, scheduledWorkEndAt: end
  }));
});
