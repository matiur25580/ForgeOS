import assert from "node:assert/strict";
import test from "node:test";
import { replaceWorkforceProfileSchema, technicianCapacityQuerySchema, workforceListSchema } from "./workforce.schemas.js";

test("workforce profile normalizes skills and rejects duplicate plants", () => {
  const parsed = replaceWorkforceProfileSchema.safeParse({ plantIds: ["507f1f77bcf86cd799439011"], skills: ["Electrical Repair", "inspection"], weeklyCapacityMinutes: 2400, status: "active" });
  assert.equal(parsed.success, true);
  if (parsed.success) assert.deepEqual(parsed.data.skills, ["electrical_repair", "inspection"]);
  const duplicate = replaceWorkforceProfileSchema.safeParse({ plantIds: ["507f1f77bcf86cd799439011", "507f1f77bcf86cd799439011"], skills: [], weeklyCapacityMinutes: 2400, status: "active" });
  assert.equal(duplicate.success, false);
});

test("workforce filters are strict and validate skill filters", () => {
  assert.equal(workforceListSchema.safeParse({ skill: "Mechanical Service", status: "active" }).success, true);
  assert.equal(workforceListSchema.safeParse({ organizationId: "507f1f77bcf86cd799439011" }).success, false);
});

test("capacity window is bounded to 31 days", () => {
  assert.equal(technicianCapacityQuerySchema.safeParse({ from: "2026-11-01", to: "2026-11-30" }).success, true);
  assert.equal(technicianCapacityQuerySchema.safeParse({ from: "2026-11-01", to: "2027-01-01" }).success, false);
});
