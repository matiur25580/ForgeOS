import assert from "node:assert/strict";
import test from "node:test";
import { auditRetryDelayMs, MAX_AUDIT_DELIVERY_ATTEMPTS } from "./audit-outbox.service.js";

test("outbox retry delay grows exponentially and is capped", () => {
  assert.equal(auditRetryDelayMs(1), 1_000);
  assert.equal(auditRetryDelayMs(2), 2_000);
  assert.equal(auditRetryDelayMs(3), 4_000);
  assert.equal(auditRetryDelayMs(99), 60 * 60 * 1_000);
  assert.equal(MAX_AUDIT_DELIVERY_ATTEMPTS, 8);
});

test("outbox retry delay clamps invalid low attempts to the first retry", () => {
  assert.equal(auditRetryDelayMs(0), 1_000);
  assert.equal(auditRetryDelayMs(-1), 1_000);
});
