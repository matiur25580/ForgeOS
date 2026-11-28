import test from "node:test";
import assert from "node:assert/strict";
import { createCorrectiveActionSchema, createInspectionSchema, createQualityPlanSchema, dispositionSchema } from "./quality.schemas.js";

const id = "507f1f77bcf86cd799439011";
test("quality plan requires unique, valid checks and ordered numeric bounds", () => {
  const base = { plantId: id, planCode: "FINAL-QA", name: "Final QA", appliesTo: "production_order", checks: [{ code: "DIM", name: "Dimension", method: "Caliper measurement", minimum: 1, maximum: 5 }] };
  assert.equal(createQualityPlanSchema.safeParse(base).success, true);
  assert.equal(createQualityPlanSchema.safeParse({ ...base, checks: [...base.checks, base.checks[0]] }).success, false);
  assert.equal(createQualityPlanSchema.safeParse({ ...base, checks: [{ ...base.checks[0], minimum: 9, maximum: 2 }] }).success, false);
  assert.equal(createQualityPlanSchema.safeParse({ ...base, organizationId: id }).success, false);
});
test("inspection result input rejects duplicate check codes and unknown fields", () => {
  const base = { planId: id, inspectionNumber: "INSP-001", productionOrderId: id, sampleSize: 5, results: [{ checkCode: "DIM", outcome: "pass" }] };
  assert.equal(createInspectionSchema.safeParse(base).success, true);
  assert.equal(createInspectionSchema.safeParse({ ...base, results: [...base.results, base.results[0]] }).success, false);
  assert.equal(createInspectionSchema.safeParse({ ...base, tenantId: id }).success, false);
  assert.equal(createInspectionSchema.safeParse({ ...base, sampleSize: 0 }).success, false);
});
test("disposition requires an allowed outcome and explanatory notes", () => {
  assert.equal(dispositionSchema.safeParse({ disposition: "rework", dispositionNotes: "Route to rework cell" }).success, true);
  assert.equal(dispositionSchema.safeParse({ disposition: "use_as_is", dispositionNotes: "" }).success, false);
  assert.equal(dispositionSchema.safeParse({ disposition: "scrap", dispositionNotes: "Reject" }).success, false);
});
test("corrective action requires a tenant assignee reference and a plan", () => {
  const base = { actionNumber: "CAPA-001", nonConformanceId: id, title: "Correct fixture", actionPlan: "Replace fixture and validate first-off output", assignedTo: id };
  assert.equal(createCorrectiveActionSchema.safeParse(base).success, true);
  assert.equal(createCorrectiveActionSchema.safeParse({ ...base, organizationId: id }).success, false);
  assert.equal(createCorrectiveActionSchema.safeParse({ ...base, actionPlan: "bad" }).success, false);
});
