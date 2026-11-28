import assert from "node:assert/strict";
import test from "node:test";
import { intelligenceQuerySchema } from "./operations-intelligence.schemas.js";

test("accepts a valid tenant dashboard reporting window", () => {
  const result = intelligenceQuerySchema.safeParse({ startDate: "2026-11-01T00:00:00.000Z", endDate: "2026-11-28T00:00:00.000Z" });
  assert.equal(result.success, true);
});
test("rejects reversed and overlong reporting windows", () => {
  assert.equal(intelligenceQuerySchema.safeParse({ startDate: "2026-11-28T00:00:00Z", endDate: "2026-11-01T00:00:00Z" }).success, false);
  assert.equal(intelligenceQuerySchema.safeParse({ startDate: "2026-01-01T00:00:00Z", endDate: "2026-11-01T00:00:00Z" }).success, false);
});
test("rejects unknown query fields and malformed plant IDs", () => {
  assert.equal(intelligenceQuerySchema.safeParse({ organizationId: "client-controlled" }).success, false);
  assert.equal(intelligenceQuerySchema.safeParse({ plantId: "not-an-object-id" }).success, false);
});
