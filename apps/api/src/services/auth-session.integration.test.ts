import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";

const integrationUri = process.env.FORGEOS_MONGODB_INTEGRATION_URI;
process.env.NODE_ENV = "test";
process.env.MONGODB_URI = integrationUri ?? "mongodb://127.0.0.1:27017/forgeos-auth-test";
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET ?? "forgeos-test-only-secret-with-more-than-32-characters";
process.env.WEB_ORIGIN = process.env.WEB_ORIGIN ?? "http://localhost:5173";

const [{ default: mongoose, Types }, { rotateSession, AuthError }, { User }, { Organization }, { Membership }, { Session }] = await Promise.all([
  import("mongoose"),
  import("./auth.service.js"),
  import("../models/user.model.js"),
  import("../models/organization.model.js"),
  import("../models/membership.model.js"),
  import("../models/session.model.js")
]);

let connected = false;
const fixtureIds: { userId?: InstanceType<typeof Types.ObjectId>; organizationId?: InstanceType<typeof Types.ObjectId>; tokenFamily?: string } = {};

after(async () => {
  if (connected) {
    if (fixtureIds.tokenFamily) await Session.deleteMany({ tokenFamily: fixtureIds.tokenFamily });
    if (fixtureIds.userId && fixtureIds.organizationId) {
      await Membership.deleteMany({ userId: fixtureIds.userId, organizationId: fixtureIds.organizationId });
      await User.deleteOne({ _id: fixtureIds.userId });
      await Organization.deleteOne({ _id: fixtureIds.organizationId });
    }
    await mongoose.disconnect();
  }
});

test("concurrent refresh-token reuse revokes the complete token family", {
  skip: !integrationUri
}, async () => {
  await mongoose.connect(integrationUri!);
  connected = true;

  const userId = new Types.ObjectId();
  const organizationId = new Types.ObjectId();
  const tokenFamily = randomUUID();
  const refreshToken = randomUUID() + randomUUID();
  fixtureIds.userId = userId;
  fixtureIds.organizationId = organizationId;
  fixtureIds.tokenFamily = tokenFamily;

  await User.create({
    _id: userId,
    email: `refresh-race-${randomUUID()}@example.test`,
    passwordHash: "not-used-by-this-test",
    firstName: "Refresh",
    lastName: "Race",
    status: "active"
  });
  await Organization.create({
    _id: organizationId,
    name: "Refresh Race Fixture",
    slug: `refresh-race-${randomUUID().slice(0, 8)}`,
    status: "active"
  });
  await Membership.create({ userId, organizationId, role: "owner", status: "active" });
  await Session.create({
    userId,
    organizationId,
    refreshTokenHash: createHash("sha256").update(refreshToken).digest("hex"),
    tokenFamily,
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null
  });

  const attempts = await Promise.allSettled([
    rotateSession(refreshToken, {}),
    rotateSession(refreshToken, {})
  ]);
  assert.equal(attempts.filter(result => result.status === "fulfilled").length, 1,
    "only one request may rotate a refresh token successfully");

  const family = await Session.find({ tokenFamily }).lean();
  assert.ok(family.length >= 2, "the fixture and at least one replacement session should exist");
  assert.ok(family.every(session => session.revokedAt instanceof Date),
    "a concurrent replay must revoke the old and newly issued sessions in the token family");

  const rejected = attempts.find(result => result.status === "rejected");
  assert.ok(rejected && rejected.status === "rejected");
  assert.ok(rejected.reason instanceof AuthError);
  assert.ok(["REFRESH_TOKEN_REUSE", "SESSION_ROTATION_CONFLICT"].includes(rejected.reason.code));
});
