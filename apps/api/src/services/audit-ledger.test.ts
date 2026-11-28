import assert from "node:assert/strict";
import test from "node:test";
import { AUDIT_GENESIS_HASH, calculateAuditHash, normalizeAuditMetadata, verifyAuditEntries } from "../services/audit-ledger.service.js";

const base = {
  organizationId: "507f1f77bcf86cd799439011", sequence: 1,
  actorUserId: "507f1f77bcf86cd799439012", action: "asset.status_changed",
  resourceType: "asset", resourceId: "asset-1", requestId: "req-1",
  occurredAt: "2026-11-28T00:00:00.000Z", metadata: { toStatus: "maintenance", fromStatus: "operational" },
  previousHash: AUDIT_GENESIS_HASH
};

test("audit hashes are deterministic regardless of metadata key order", () => {
  const reversed = { ...base, metadata: { fromStatus: "operational", toStatus: "maintenance" } };
  assert.equal(calculateAuditHash(base), calculateAuditHash(reversed));
});

test("audit hashes change when any chained field changes", () => {
  assert.notEqual(calculateAuditHash(base), calculateAuditHash({ ...base, action: "asset.updated" }));
  assert.notEqual(calculateAuditHash(base), calculateAuditHash({ ...base, previousHash: "f".repeat(64) }));
  assert.notEqual(calculateAuditHash(base), calculateAuditHash({ ...base, sequence: 2 }));
});

test("audit metadata rejects secrets and personal contact fields", () => {
  assert.throws(() => normalizeAuditMetadata({ accessToken: "do-not-store" }));
  assert.throws(() => normalizeAuditMetadata({ email: "person@example.com" }));
  assert.throws(() => normalizeAuditMetadata({ note: "x".repeat(201) }));
});

test("audit metadata allows bounded scalar operational facts", () => {
  assert.deepEqual(normalizeAuditMetadata({ fromStatus: "operational", toStatus: "maintenance", urgent: true, count: 3 }), {
    fromStatus: "operational", toStatus: "maintenance", urgent: true, count: 3
  });
});

test("audit chain verifier accepts a valid linked sequence and detects tampering", () => {
  const first = { ...base, hash: calculateAuditHash(base) };
  const secondPayload = { ...base, sequence: 2, action: "asset.status_changed", previousHash: first.hash };
  const second = { ...secondPayload, hash: calculateAuditHash(secondPayload) };
  assert.equal(verifyAuditEntries([first, second]).valid, true);
  assert.equal(verifyAuditEntries([first, { ...second, action: "asset.deleted" }]).valid, false);
  assert.equal(verifyAuditEntries([second]).valid, false);
});
