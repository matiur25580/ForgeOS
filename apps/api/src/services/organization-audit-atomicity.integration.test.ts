import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Server } from "node:http";

process.env.NODE_ENV = "test";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/forgeos-organization-audit-test";
process.env.JWT_ACCESS_SECRET = "forgeos-test-only-secret-with-more-than-32-characters";
process.env.WEB_ORIGIN = "http://localhost:5173";
process.env.API_PREFIX = "/api/v1";

const integrationUri = process.env.FORGEOS_MONGODB_INTEGRATION_URI;
const mongoose = (await import("mongoose")).default;
const { app } = await import("../app.js");
const { register, login } = await import("./auth.service.js");
const { Organization } = await import("../models/organization.model.js");
const { Membership } = await import("../models/membership.model.js");
const { User } = await import("../models/user.model.js");
const { Session } = await import("../models/session.model.js");
const { AuditLedgerEntry, AuditLedgerHead } = await import("../models/audit-ledger.model.js");
const { AuditOutbox } = await import("../models/audit-outbox.model.js");
const { verifyAuditChain } = await import("./audit-ledger.service.js");

let server: Server | undefined;
const organizationIds: string[] = [];
const userIds: string[] = [];

after(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()));
    server = undefined;
  }
  if (mongoose.connection.readyState === 1) {
    if (organizationIds.length) {
      await Promise.all([
        Membership.deleteMany({ organizationId: { $in: organizationIds } }),
        AuditLedgerEntry.collection.deleteMany({ organizationId: { $in: organizationIds.map(id => new mongoose.Types.ObjectId(id)) } }),
        AuditLedgerHead.deleteMany({ organizationId: { $in: organizationIds } }),
        AuditOutbox.deleteMany({ organizationId: { $in: organizationIds } }),
        Organization.deleteMany({ _id: { $in: organizationIds } })
      ]);
    }
    if (userIds.length) {
      await Promise.all([
        Membership.deleteMany({ userId: { $in: userIds } }),
        Session.deleteMany({ userId: { $in: userIds } }),
        User.deleteMany({ _id: { $in: userIds } })
      ]);
    }
    await mongoose.disconnect();
  }
});

test("organization and membership administration commit atomically with tenant audit entries", {
  skip: !integrationUri
}, async () => {
  await mongoose.connect(integrationUri!);
  const activeServer = app.listen(0, "127.0.0.1");
  server = activeServer;
  await new Promise<void>((resolve, reject) => {
    activeServer.once("listening", resolve);
    activeServer.once("error", reject);
  });
  const address = activeServer.address();
  if (!address || typeof address === "string") throw new Error("Test server did not bind to a TCP port.");
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const unique = randomUUID();

  const owner = await register({
    email: `org-audit-owner-${unique}@example.test`, password: "Test-only-password-42!",
    firstName: "Org", lastName: "Owner", organizationName: `Owner Org ${unique}`,
    organizationSlug: `owner-${unique.slice(0, 8)}`
  }, { ipAddress: "127.0.0.1", userAgent: "organization audit integration test" });
  const member = await register({
    email: `org-audit-member-${unique}@example.test`, password: "Test-only-password-42!",
    firstName: "Org", lastName: "Member", organizationName: `Member Org ${unique}`,
    organizationSlug: `member-${unique.slice(0, 8)}`
  }, { ipAddress: "127.0.0.1", userAgent: "organization audit integration test" });
  organizationIds.push(owner.organization.id, member.organization.id);
  userIds.push(owner.user.id, member.user.id);

  const request = (path: string, init: RequestInit = {}) => fetch(baseUrl + path, {
    ...init,
    headers: {
      authorization: `Bearer ${owner.accessToken}`,
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers
    }
  });
  const json = (value: unknown) => JSON.stringify(value);

  // Failure while writing the audit outbox must roll back the organization
  // and its initial owner membership as one unit.
  const outboxModel = AuditOutbox as unknown as { create: unknown };
  const originalCreate = outboxModel.create;
  outboxModel.create = async () => { throw new Error("injected organization audit outbox failure"); };
  try {
    const failedSlug = `rollback-${unique.slice(0, 8)}`;
    const failed = await request("/api/v1/organizations", {
      method: "POST", body: json({ name: "Rollback Organization", slug: failedSlug })
    });
    assert.equal(failed.status, 500);
    assert.equal(await Organization.countDocuments({ slug: failedSlug }), 0);
    assert.equal(await AuditLedgerEntry.countDocuments({ organizationId: owner.organization.id }), 1);
  } finally {
    outboxModel.create = originalCreate;
  }

  const created = await request("/api/v1/organizations", {
    method: "POST",
    body: json({ name: "Operations Workspace", slug: `ops-${unique.slice(0, 8)}` })
  });
  assert.equal(created.status, 201);
  const createdBody = await created.json() as { data: { organization: { _id: string } } };
  const createdOrganizationId = createdBody.data.organization._id;
  organizationIds.push(createdOrganizationId);

  // Membership writes and audit writes must also roll back together.
  outboxModel.create = async () => { throw new Error("injected membership audit outbox failure"); };
  try {
    const failedMembership = await request(`/api/v1/organizations/${owner.organization.id}/members`, {
      method: "POST", body: json({ email: member.user.email, role: "viewer" })
    });
    assert.equal(failedMembership.status, 500);
    assert.equal(await Membership.countDocuments({
      organizationId: owner.organization.id, userId: member.user.id, status: "active"
    }), 0);
    assert.equal(await AuditLedgerEntry.countDocuments({ organizationId: owner.organization.id }), 1);
  } finally {
    outboxModel.create = originalCreate;
  }

  const added = await request(`/api/v1/organizations/${owner.organization.id}/members`, {
    method: "POST", body: json({ email: member.user.email, role: "viewer" })
  });
  assert.equal(added.status, 201);
  const addedBody = await added.json() as { data: { membership: { _id: string } } };
  const membershipId = addedBody.data.membership._id;

  const memberSession = await login({
    email: member.user.email, password: "Test-only-password-42!", organizationSlug: owner.organization.slug
  }, { ipAddress: "127.0.0.1", userAgent: "membership status integration test" }, "member-status-login");
  const statusPath = `/api/v1/organizations/${owner.organization.id}/members/${membershipId}/status`;
  const suspended = await request(statusPath, { method: "PATCH", body: json({ status: "suspended" }) });
  assert.equal(suspended.status, 200);
  assert.equal(await Session.countDocuments({
    userId: member.user.id, organizationId: owner.organization.id, revokedAt: null
  }), 0, "suspending a member must revoke all of their sessions in that tenant");
  await assert.rejects(
    login({ email: member.user.email, password: "Test-only-password-42!", organizationSlug: owner.organization.slug },
      { ipAddress: "127.0.0.1", userAgent: "membership status integration test" }),
    { code: "ORGANIZATION_ACCESS_DENIED" }
  );

  const reactivated = await request(statusPath, { method: "PATCH", body: json({ status: "active" }) });
  assert.equal(reactivated.status, 200);
  const memberSessionAfterReactivation = await login({
    email: member.user.email, password: "Test-only-password-42!", organizationSlug: owner.organization.slug
  }, { ipAddress: "127.0.0.1", userAgent: "membership status integration test" }, "member-status-login-again");
  const revoked = await request(statusPath, { method: "PATCH", body: json({ status: "revoked" }) });
  assert.equal(revoked.status, 200);
  assert.equal(await Session.countDocuments({
    userId: member.user.id, organizationId: owner.organization.id, revokedAt: null
  }), 0, "revoking a member must revoke all of their sessions in that tenant");
  assert.ok(memberSession.accessToken);
  assert.ok(memberSessionAfterReactivation.accessToken);

  const ownerMembership = await Membership.findOne({
    userId: owner.user.id, organizationId: owner.organization.id, role: "owner", status: "active"
  }).select("_id");
  assert.ok(ownerMembership);
  const lastOwnerAttempt = await request(
    `/api/v1/organizations/${owner.organization.id}/members/${ownerMembership._id}/status`,
    { method: "PATCH", body: json({ status: "suspended" }) }
  );
  assert.equal(lastOwnerAttempt.status, 409, "the final active owner cannot be suspended");

  const createdOrgEntries = await AuditLedgerEntry.find({ organizationId: createdOrganizationId }).sort({ sequence: 1 }).lean();
  assert.deepEqual(createdOrgEntries.map(entry => entry.action), ["organization.created"]);
  const ownerOrgEntries = await AuditLedgerEntry.find({ organizationId: owner.organization.id }).sort({ sequence: 1 }).lean();
  assert.deepEqual(ownerOrgEntries.map(entry => entry.action), ["auth.registered", "organization.member_added", "auth.login_succeeded", "organization.member_status_changed", "organization.member_status_changed", "auth.login_succeeded", "organization.member_status_changed"]);
  assert.equal((await verifyAuditChain(createdOrganizationId)).valid, true);
  assert.equal((await verifyAuditChain(owner.organization.id)).valid, true);
  assert.equal(await AuditOutbox.countDocuments({ organizationId: createdOrganizationId }), 1);
  assert.equal(await AuditOutbox.countDocuments({ organizationId: owner.organization.id }), 7);
});
