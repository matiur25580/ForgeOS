import assert from "node:assert/strict";
import test from "node:test";
import { evaluateAuditOutboxHealth } from "./audit-outbox-health.service.js";

test("reports healthy when pending work is recent", () => {
  const now = new Date("2026-11-28T12:00:00.000Z");
  const result = evaluateAuditOutboxHealth({ pending: 2, inFlight: 1, delivered: 10, failed: 0, expiredLeases: 0, oldestPendingAt: new Date("2026-11-28T11:59:00.000Z"), now });
  assert.equal(result.state, "healthy"); assert.equal(result.oldestPendingAgeMs, 60_000);
});
test("reports degraded for an aged pending backlog", () => {
  const now = new Date("2026-11-28T12:10:00.000Z");
  const result = evaluateAuditOutboxHealth({ pending: 3, inFlight: 0, delivered: 2, failed: 0, expiredLeases: 0, oldestPendingAt: new Date("2026-11-28T12:00:00.000Z"), now });
  assert.equal(result.state, "degraded"); assert.equal(result.oldestPendingAgeMs, 600_000);
});
test("requires attention for failed messages or expired leases", () => {
  const now = new Date("2026-11-28T12:10:00.000Z");
  for (const extra of [{ failed: 1, expiredLeases: 0 }, { failed: 0, expiredLeases: 1 }]) {
    const result = evaluateAuditOutboxHealth({ pending: 0, inFlight: 0, delivered: 2, failed: extra.failed, expiredLeases: extra.expiredLeases, oldestPendingAt: null, now });
    assert.equal(result.state, "attention_required");
  }
});
test("does not report negative pending age", () => {
  const now = new Date("2026-11-28T12:00:00.000Z");
  const result = evaluateAuditOutboxHealth({ pending: 1, inFlight: 0, delivered: 0, failed: 0, expiredLeases: 0, oldestPendingAt: new Date("2026-11-28T12:01:00.000Z"), now });
  assert.equal(result.oldestPendingAgeMs, 0);
});