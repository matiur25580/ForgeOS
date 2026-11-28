import assert from "node:assert/strict";
import test from "node:test";
import { signAuditCheckpoint, verifyAuditCheckpoint } from "./audit-checkpoint.service.js";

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
