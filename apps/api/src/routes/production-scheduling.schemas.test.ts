import test from "node:test";
import assert from "node:assert/strict";
import { createProductionScheduleSchema, productionScheduleListSchema, updateProductionScheduleSchema } from "./production-scheduling.schemas.js";

const valid = {
  plantId: "507f1f77bcf86cd799439011",
  productionOrderId: "507f1f77bcf86cd799439012",
  operationId: "507f1f77bcf86cd799439013",
  resourceType: "work_cell",
  workCellCode: "cell-a",
  scheduledStartAt: "2026-12-01T08:00:00.000Z",
  durationMinutes: 120
};

test("schedule schema normalizes work-cell resources and parses dates", () => {
  const result = createProductionScheduleSchema.parse(valid);
  assert.equal(result.workCellCode, "CELL-A");
  assert.equal(result.durationMinutes, 120);
  assert.ok(result.scheduledStartAt instanceof Date);
});

test("schedule schema requires exactly the resource identifier for its resource type", () => {
  assert.throws(() => createProductionScheduleSchema.parse({ ...valid, resourceType: "asset" }));
  assert.throws(() => createProductionScheduleSchema.parse({ ...valid, assetId: "507f1f77bcf86cd799439014" }));
});

test("schedule schema rejects client-controlled tenant and lifecycle fields", () => {
  assert.throws(() => createProductionScheduleSchema.parse({ ...valid, organizationId: "507f1f77bcf86cd799439011" }));
  assert.throws(() => createProductionScheduleSchema.parse({ ...valid, status: "published" }));
});

test("schedule update requires a reason and bounded duration", () => {
  assert.throws(() => updateProductionScheduleSchema.parse({ scheduledStartAt: valid.scheduledStartAt, durationMinutes: 60 }));
  assert.throws(() => updateProductionScheduleSchema.parse({ scheduledStartAt: valid.scheduledStartAt, durationMinutes: 20000, reason: "Change" }));
  assert.equal(updateProductionScheduleSchema.parse({ scheduledStartAt: valid.scheduledStartAt, durationMinutes: 60, reason: "Machine availability changed" }).durationMinutes, 60);
});

test("schedule list validates date range and pagination", () => {
  assert.equal(productionScheduleListSchema.parse({ page: "2", limit: "25" }).page, 2);
  assert.throws(() => productionScheduleListSchema.parse({ from: "2026-12-03", to: "2026-12-01" }));
});
