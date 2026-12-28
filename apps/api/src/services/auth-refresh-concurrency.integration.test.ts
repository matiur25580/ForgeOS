import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

process.env.NODE_ENV = "test";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/forgeos-auth-test";
process.env.JWT_ACCESS_SECRET = "forgeos-test-only-secret-with-more-than-32-characters";
process.env.WEB_ORIGIN = "http://localhost:5173";
process.env.API_PREFIX = "/api/v1";

const integrationUri = process.env.FORGEOS_MONGODB_INTEGRATION_URI;
const requireIntegration = process.env.CI === "true";
const mongoose = await import("mongoose").then(module => module.default);
const { AuthError, register, rotateSession } = await import("./auth.service.js");
const { Membership } = await import("../models/membership.model.js");
const { Organization } = await import("../models/organization.model.js");
const { Session } = await import("../models/session.model.js");
const { User } = await import("../models/user.model.js");
const { AuditLedgerEntry, AuditLedgerHead } = await import("../models/audit-ledger.model.js");
const { AuditOutbox } = await import("../models/audit-outbox.model.js");

let connected = false;

after(async () => {
  if (connected) await mongoose.disconnect();
});

test("concurrent refresh requests cannot create multiple active sessions from one refresh token", {
  skip: !integrationUri && !requireIntegration
}, async () => {
  assert.ok(integrationUri, "FORGEOS_MONGODB_INTEGRATION_URI is required in CI; refresh replay coverage must not be skipped");
  if (!connected) {
    await mongoose.connect(integrationUri!);
    connected = true;
  }

  const unique = randomUUID();
  const email = `refresh-race-${unique}@example.test`;
  let userId: string | undefined;
  let organizationId: string | undefined;
  let originalSessionId: string | undefined;

  try {
    const initial = await register({
      email,
      password: "Test-only-password-42!",
      firstName: "Refresh",
      lastName: "Race",
      organizationName: `Refresh Race ${unique}`,
      organizationSlug: `refresh-race-${unique.slice(0, 8)}`
    }, { ipAddress: "127.0.0.1", userAgent: "ForgeOS auth integration test" });

    userId = initial.user.id;
    organizationId = initial.organization.id;
    originalSessionId = initial.sessionId;

    const requestIds = [
      `refresh-race-a-${unique}`,
      `refresh-race-b-${unique}`
    ];
    const outcomes = await Promise.allSettled([
      rotateSession(initial.refreshToken, { ipAddress: "127.0.0.1", userAgent: "refresh-race-a" }, requestIds[0]),
      rotateSession(initial.refreshToken, { ipAddress: "127.0.0.1", userAgent: "refresh-race-b" }, requestIds[1])
    ]);

    const fulfilled = outcomes.filter(outcome => outcome.status === "fulfilled");
    assert.ok(fulfilled.length <= 1, "a refresh token must not produce more than one successful rotation");
    const rejected = outcomes.filter(outcome => outcome.status === "rejected");
    assert.equal(rejected.length, 1, "exactly one concurrent request must be rejected");
    const failure = rejected[0];
    assert.ok(failure && failure.status === "rejected");
    assert.ok(failure.reason instanceof AuthError, "replay must fail with an authentication error");
    assert.equal(failure.reason.status, 401);
    assert.equal(failure.reason.code, "REFRESH_TOKEN_REUSE");

    const sessions = await Session.find({ userId, organizationId }).lean();
    assert.equal(sessions.length, fulfilled.length + 1, "only the original session and at most one replacement may exist");
    const original = await Session.findById(originalSessionId).lean();
    assert.ok(original?.revokedAt, "the original refresh session must be revoked");
    assert.ok(
      sessions.every(session => session.revokedAt instanceof Date),
      "detected replay must revoke every session in the token family, including any replacement"
    );
    assert.equal(new Set(sessions.map(session => session.tokenFamily)).size, 1, "rotation must preserve the token family");
    const reuseAudit = await AuditLedgerEntry.findOne({
      organizationId,
      action: "auth.refresh_reuse_detected",
      resourceId: originalSessionId
    }).lean();
    assert.ok(reuseAudit, "detected replay must create an audit ledger entry for the original session");
    assert.equal(
      await AuditLedgerEntry.countDocuments({
        organizationId,
        action: "auth.refresh_reuse_detected",
        resourceId: originalSessionId
      }),
      1,
      "one concurrent refresh race must produce exactly one replay audit event"
    );
    assert.ok(reuseAudit.requestId, "the replay audit event must include a request ID");
    assert.ok(
      requestIds.includes(reuseAudit.requestId),
      "the replay audit event must retain the request ID of the losing concurrent request"
    );
    const reuseOutbox = await AuditOutbox.findOne({
      organizationId,
      "payload.action": "auth.refresh_reuse_detected",
      "payload.resourceId": originalSessionId
    }).lean();
    assert.ok(reuseOutbox?.payload, "detected replay must create an audit outbox record with a payload");
    assert.equal(reuseOutbox.sequence, reuseAudit.sequence, "outbox event must correspond to the replay ledger entry");
    assert.equal(reuseOutbox.payload.auditHash, reuseAudit.hash, "outbox must carry the replay ledger hash");
  } finally {
    if (userId && organizationId) {
      await Promise.all([
        Session.deleteMany({ userId, organizationId }),
        Membership.deleteMany({ userId, organizationId }),
        AuditLedgerEntry.collection.deleteMany({ organizationId: new mongoose.Types.ObjectId(organizationId) }),
        AuditLedgerHead.deleteMany({ organizationId }),
        AuditOutbox.deleteMany({ organizationId })
      ]);
      await Organization.deleteOne({ _id: organizationId });
      await User.deleteOne({ _id: userId });
    } else {
      await User.deleteOne({ email });
    }
  }
});
