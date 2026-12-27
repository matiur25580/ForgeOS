import assert from "node:assert/strict";
import test from "node:test";
import { signAuditCheckpoint, verifyAuditCheckpoint, verifyCheckpointAgainstEntries } from "./audit-checkpoint.service.js";
import { AUDIT_GENESIS_HASH, calculateAuditHash } from "./audit-ledger.service.js";

const payload = {
  organizationId: "507f1f77bcf86cd799439011",
  sequence: 42,
  headHash: "a".repeat(64),
  keyId: "integration-test-key",
  algorithm: "HMAC-SHA256" as const,
  signedAt: "2026-11-28T00:00:00.000Z"
};
const secret = "test-only-signing-secret-with-at-least-32-characters";

test("audit checkpoint signatures verify only for the exact tenant head payload", () => {
  const signature = signAuditCheckpoint(payload, secret);
  assert.equal(verifyAuditCheckpoint(payload, signature, secret), true);
  assert.equal(verifyAuditCheckpoint({ ...payload, sequence: 43 }, signature, secret), false);
  assert.equal(verifyAuditCheckpoint({ ...payload, organizationId: "507f1f77bcf86cd799439012" }, signature, secret), false);
});

test("checkpoint verification rejects malformed signatures and weak keys", () => {
  assert.equal(verifyAuditCheckpoint(payload, "not-a-signature", secret), false);
  assert.throws(() => signAuditCheckpoint(payload, "short"));
});

test("checkpoint verification validates the exact historical ledger prefix", () => {
  const firstPayload = {
    organizationId: payload.organizationId, sequence: 1, actorUserId: "507f1f77bcf86cd799439012",
    action: "asset.created", resourceType: "asset", resourceId: "asset-1",
    requestId: "req-1", occurredAt: "2026-11-28T00:00:00.000Z",
    metadata: { source: "integration-test" }, previousHash: AUDIT_GENESIS_HASH
  };
  const first = { ...firstPayload, hash: calculateAuditHash(firstPayload) };
  const secondPayload = {
    ...firstPayload, sequence: 2, action: "asset.updated",
    previousHash: first.hash, occurredAt: "2026-11-28T00:01:00.000Z"
  };
  const second = { ...secondPayload, hash: calculateAuditHash(secondPayload) };
  const checkpoint = { organizationId: payload.organizationId, sequence: 2, headHash: second.hash };

  assert.equal(verifyCheckpointAgainstEntries(checkpoint, [first, second]), true);
  assert.equal(verifyCheckpointAgainstEntries(checkpoint, [first]), false);
  assert.equal(verifyCheckpointAgainstEntries({ ...checkpoint, headHash: first.hash }, [first, second]), false);
  assert.equal(verifyCheckpointAgainstEntries(checkpoint, [first, { ...second, action: "asset.deleted" }]), false);
  assert.equal(verifyCheckpointAgainstEntries({ ...checkpoint, organizationId: "507f1f77bcf86cd799439013" }, [first, second]), false);
});

test("genesis checkpoint matches only an empty ledger", () => {
  assert.equal(verifyCheckpointAgainstEntries({
    organizationId: payload.organizationId, sequence: 0, headHash: AUDIT_GENESIS_HASH
  }, []), true);
  assert.equal(verifyCheckpointAgainstEntries({
    organizationId: payload.organizationId, sequence: 0, headHash: "a".repeat(64)
  }, []), false);
  assert.equal(verifyCheckpointAgainstEntries({
    organizationId: payload.organizationId, sequence: 0, headHash: AUDIT_GENESIS_HASH
  }, [{ ...({} as never) }]), false);
});
