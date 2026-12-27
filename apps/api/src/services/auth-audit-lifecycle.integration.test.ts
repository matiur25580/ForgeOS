import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

process.env.NODE_ENV = "test";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/forgeos-auth-audit-test";
process.env.JWT_ACCESS_SECRET = "forgeos-test-only-secret-with-more-than-32-characters";
process.env.WEB_ORIGIN = "http://localhost:5173";
process.env.API_PREFIX = "/api/v1";

const integrationUri = process.env.FORGEOS_MONGODB_INTEGRATION_URI;
const mongoose = (await import("mongoose")).default;
const { register, login, rotateSession, revokeRefreshToken } = await import("./auth.service.js");
const { User } = await import("../models/user.model.js");
const { Organization } = await import("../models/organization.model.js");
const { Membership } = await import("../models/membership.model.js");
const { Session } = await import("../models/session.model.js");
const { AuditLedgerEntry, AuditLedgerHead } = await import("../models/audit-ledger.model.js");
const { AuditOutbox } = await import("../models/audit-outbox.model.js");
const { verifyAuditChain } = await import("./audit-ledger.service.js");

let connected = false;
const organizationIds: string[] = [];
const userIds: string[] = [];

after(async () => {
  if (connected) {
    if (organizationIds.length) {
      const ids = organizationIds.map(id => new mongoose.Types.ObjectId(id));
      await Promise.all([
        Membership.deleteMany({ organizationId: { $in: ids } }),
        Session.deleteMany({ organizationId: { $in: ids } }),
        AuditLedgerEntry.collection.deleteMany({ organizationId: { $in: ids } }),
        AuditLedgerHead.deleteMany({ organizationId: { $in: ids } }),
        AuditOutbox.deleteMany({ organizationId: { $in: ids } }),
        Organization.deleteMany({ _id: { $in: ids } })
      ]);
    }
    if (userIds.length) await User.deleteMany({ _id: { $in: userIds } });
    await mongoose.disconnect();
  }
});

test("authentication lifecycle and security revocations are atomically audited", {
  skip: !integrationUri
}, async () => {
  await mongoose.connect(integrationUri!);
  connected = true;
  const unique = randomUUID();
  const email = `auth-audit-${unique}@example.test`;
  const password = "Test-only-password-42!";
  const meta = { ipAddress: "127.0.0.1", userAgent: "ForgeOS auth audit integration test" };

  const registered = await register({
    email, password, firstName: "Audit", lastName: "Lifecycle",
    organizationName: `Auth Audit ${unique}`, organizationSlug: `auth-audit-${unique.slice(0, 8)}`
  }, meta, `register-${unique}`);
  userIds.push(registered.user.id);
  organizationIds.push(registered.organization.id);

  const peer = await register({
    email: `auth-audit-peer-${unique}@example.test`, password, firstName: "Audit", lastName: "Peer",
    organizationName: `Auth Audit Peer ${unique}`, organizationSlug: `auth-peer-${unique.slice(0, 8)}`
  }, meta, `peer-register-${unique}`);
  userIds.push(peer.user.id);
  organizationIds.push(peer.organization.id);

  const loggedIn = await login({ email, password, organizationSlug: registered.organization.slug }, meta, `login-${unique}`);
  const sourceSession = await Session.findById(loggedIn.sessionId).select("+refreshTokenHash").lean();
  assert.ok(sourceSession);
  // Simulate a colliding token-family identifier in another tenant. Revocation
  // must still be constrained by both user and organization ownership.
  await Session.create({
    userId: peer.user.id,
    organizationId: peer.organization.id,
    refreshTokenHash: `cross-tenant-shadow-${unique}`,
    tokenFamily: sourceSession.tokenFamily,
    expiresAt: new Date(Date.now() + 86_400_000),
    revokedAt: null,
    ipAddress: "127.0.0.1",
    userAgent: "cross-tenant revocation regression"
  });
  const refreshed = await rotateSession(loggedIn.refreshToken, meta, `refresh-${unique}`);
  await revokeRefreshToken(refreshed.refreshToken, `logout-${unique}`);

  await assert.rejects(
    rotateSession(loggedIn.refreshToken, meta, `reuse-${unique}`),
    { code: "REFRESH_TOKEN_REUSE" }
  );
  assert.equal(await Session.countDocuments({
    userId: peer.user.id, organizationId: peer.organization.id,
    tokenFamily: sourceSession.tokenFamily, revokedAt: null
  }), 1, "replay revocation must not affect a different tenant or user even if tokenFamily collides");

  const expiredLogin = await login({ email, password, organizationSlug: registered.organization.slug }, meta, `expired-login-${unique}`);
  await Session.updateOne({ _id: expiredLogin.sessionId }, { $set: { expiresAt: new Date(Date.now() - 1_000) } });
  await assert.rejects(
    rotateSession(expiredLogin.refreshToken, meta, `expired-${unique}`),
    { code: "SESSION_EXPIRED" }
  );

  const revokedMembershipLogin = await login({ email, password, organizationSlug: registered.organization.slug }, meta, `membership-login-${unique}`);
  await Membership.updateOne(
    { userId: registered.user.id, organizationId: registered.organization.id },
    { $set: { status: "suspended" } }
  );
  await assert.rejects(
    rotateSession(revokedMembershipLogin.refreshToken, meta, `membership-revoked-${unique}`),
    { code: "MEMBERSHIP_REVOKED" }
  );

  const entries = await AuditLedgerEntry.find({ organizationId: registered.organization.id }).sort({ sequence: 1 }).lean();
  assert.deepEqual(entries.map(entry => entry.action), [
    "auth.registered", "auth.login_succeeded", "auth.session_rotated", "auth.logout",
    "auth.refresh_reuse_detected", "auth.login_succeeded", "auth.session_expired",
    "auth.login_succeeded", "auth.membership_revoked"
  ]);
  assert.deepEqual(entries.map(entry => entry.requestId), [
    `register-${unique}`, `login-${unique}`, `refresh-${unique}`, `logout-${unique}`,
    `reuse-${unique}`, `expired-login-${unique}`, `expired-${unique}`,
    `membership-login-${unique}`, `membership-revoked-${unique}`
  ]);
  assert.ok(entries.every(entry => !JSON.stringify(entry.metadata).match(/password|token|cookie|email/i)));
  assert.equal(await AuditOutbox.countDocuments({ organizationId: registered.organization.id }), 9);
  assert.equal((await verifyAuditChain(registered.organization.id)).valid, true);
  const activeSessions = await Session.countDocuments({ userId: registered.user.id, organizationId: registered.organization.id, revokedAt: null });
  assert.equal(activeSessions, 1, "security revocations invalidate affected token families while the independent registration session remains active");
});
