import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Server } from "node:http";

process.env.NODE_ENV = "test";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/forgeos-quality-audit-test";
process.env.JWT_ACCESS_SECRET = "forgeos-test-only-secret-with-more-than-32-characters";
process.env.WEB_ORIGIN = "http://localhost:5173";
process.env.API_PREFIX = "/api/v1";

const integrationUri = process.env.FORGEOS_MONGODB_INTEGRATION_URI;
const mongoose = (await import("mongoose")).default;
const { app } = await import("../app.js");
const { register } = await import("./auth.service.js");
const { Plant } = await import("../models/plant.model.js");
const { Asset } = await import("../models/asset.model.js");
const { QualityPlan } = await import("../models/quality-plan.model.js");
const { QualityInspection } = await import("../models/quality-inspection.model.js");
const { NonConformance } = await import("../models/non-conformance.model.js");
const { CorrectiveAction } = await import("../models/corrective-action.model.js");
const { AuditLedgerEntry, AuditLedgerHead } = await import("../models/audit-ledger.model.js");
const { AuditOutbox } = await import("../models/audit-outbox.model.js");
const { verifyAuditChain } = await import("./audit-ledger.service.js");

let server: Server | undefined;
let organizationId = "";
let userId = "";

after(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()));
    server = undefined;
  }
  if (mongoose.connection.readyState === 1) {
    if (organizationId) {
      await Promise.all([
        Asset.deleteMany({ organizationId }),
        Plant.deleteMany({ organizationId }),
        QualityPlan.deleteMany({ organizationId }),
        QualityInspection.deleteMany({ organizationId }),
        NonConformance.deleteMany({ organizationId }),
        CorrectiveAction.deleteMany({ organizationId }),
        AuditLedgerEntry.collection.deleteMany({ organizationId: new mongoose.Types.ObjectId(organizationId) }),
        AuditLedgerHead.deleteMany({ organizationId }),
        AuditOutbox.deleteMany({ organizationId })
      ]);
    }
    if (userId) {
      const { Membership } = await import("../models/membership.model.js");
      const { Session } = await import("../models/session.model.js");
      const { User } = await import("../models/user.model.js");
      await Promise.all([Membership.deleteMany({ userId }), Session.deleteMany({ userId }), User.deleteOne({ _id: userId })]);
    }
    if (organizationId) {
      const { Organization } = await import("../models/organization.model.js");
      await Organization.deleteOne({ _id: organizationId });
    }
    await mongoose.disconnect();
  }
});

test("quality lifecycle mutations commit with their audit entries and roll back together", {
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
  const account = await register({
    email: `quality-audit-${unique}@example.test`,
    password: "Test-only-password-42!",
    firstName: "Quality",
    lastName: "Auditor",
    organizationName: `Quality Audit ${unique}`,
    organizationSlug: `quality-audit-${unique.slice(0, 8)}`
  }, { ipAddress: "127.0.0.1", userAgent: "quality-audit integration test" });
  organizationId = account.organization.id;
  userId = account.user.id;

  const [plant] = await Plant.create([{
    organizationId, code: `QA-${unique.slice(0, 8)}`, name: "Quality Audit Plant", createdBy: userId
  }]);
  if (!plant) throw new Error("Plant fixture creation failed.");
  const [asset] = await Asset.create([{
    organizationId, plantId: plant._id, assetCode: `AS-${unique.slice(0, 8)}`,
    name: "Quality Audit Asset", category: "production_machine", createdBy: userId, updatedBy: userId
  }]);
  if (!asset) throw new Error("Asset fixture creation failed.");

  const request = (path: string, init: RequestInit = {}) => fetch(baseUrl + path, {
    ...init,
    headers: {
      authorization: `Bearer ${account.accessToken}`,
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers
    }
  });
  const json = (value: unknown) => JSON.stringify(value);
  const baselineLedgerEntries = await AuditLedgerEntry.countDocuments({ organizationId });
  const baselineLedgerHeads = await AuditLedgerHead.countDocuments({ organizationId });
  const baselineOutboxEntries = await AuditOutbox.countDocuments({ organizationId });

  // Inject an outbox failure after the business record and ledger entry have
  // been staged. The enclosing MongoDB transaction must roll all of them back.
  const outboxModel = AuditOutbox as unknown as { create: unknown };
  const originalCreate = outboxModel.create;
  outboxModel.create = async () => { throw new Error("injected audit outbox failure"); };
  try {
    const failedPlanCode = `ROLLBACK-${unique.slice(0, 8)}`;
    const failed = await request("/api/v1/quality/plans", {
      method: "POST",
      body: json({
        plantId: String(plant._id), planCode: failedPlanCode, name: "Rollback Plan",
        appliesTo: "asset", checks: [{ code: "VISUAL", name: "Visual condition", method: "Visual inspection" }]
      })
    });
    assert.equal(failed.status, 500);
    assert.equal(await QualityPlan.countDocuments({ organizationId, planCode: failedPlanCode }), 0);
    assert.equal(await AuditLedgerEntry.countDocuments({ organizationId }), baselineLedgerEntries);
    assert.equal(await AuditLedgerHead.countDocuments({ organizationId }), baselineLedgerHeads);
    assert.equal(await AuditOutbox.countDocuments({ organizationId }), baselineOutboxEntries);
  } finally {
    outboxModel.create = originalCreate;
  }

  const planResponse = await request("/api/v1/quality/plans", {
    method: "POST",
    body: json({
      plantId: String(plant._id), planCode: `QP-${unique.slice(0, 8)}`, name: "Visual Quality Plan",
      appliesTo: "asset", checks: [{ code: "VISUAL", name: "Visual condition", method: "Visual inspection" }]
    })
  });
  assert.equal(planResponse.status, 201);
  const planBody = await planResponse.json() as { data: { plan: { _id: string } } };
  const planId = planBody.data.plan._id;

  const inspectionResponse = await request("/api/v1/quality/inspections", {
    method: "POST",
    body: json({
      planId, inspectionNumber: `INSP-${unique.slice(0, 8)}`, assetId: String(asset._id),
      sampleSize: 1, results: [{ checkCode: "VISUAL", outcome: "fail", note: "Surface defect" }]
    })
  });
  assert.equal(inspectionResponse.status, 201);
  const inspectionBody = await inspectionResponse.json() as { data: { inspection: { _id: string } } };
  const inspectionId = inspectionBody.data.inspection._id;

  const completion = await request(`/api/v1/quality/inspections/${inspectionId}/complete`, { method: "PATCH" });
  assert.equal(completion.status, 200);
  const completionBody = await completion.json() as { data: { nonConformances: Array<{ _id: string }> } };
  assert.equal(completionBody.data.nonConformances.length, 1);
  const ncId = completionBody.data.nonConformances[0]!._id;

  const actionResponse = await request("/api/v1/quality/corrective-actions", {
    method: "POST",
    body: json({
      actionNumber: `CA-${unique.slice(0, 8)}`, nonConformanceId: ncId,
      title: "Correct surface defect", actionPlan: "Rework the part and verify the surface.",
      assignedTo: userId
    })
  });
  assert.equal(actionResponse.status, 201);
  const actionBody = await actionResponse.json() as { data: { correctiveAction: { _id: string } } };
  const actionId = actionBody.data.correctiveAction._id;

  for (const [status, extra] of [
    ["in_progress", {}],
    ["verification", { verificationNotes: "Rework completed; ready for inspection." }],
    ["completed", {}]
  ] as const) {
    const response = await request(`/api/v1/quality/corrective-actions/${actionId}/status`, {
      method: "PATCH", body: json({ status, ...extra })
    });
    assert.equal(response.status, 200);
  }

  const disposition = await request(`/api/v1/quality/non-conformances/${ncId}/disposition`, {
    method: "PATCH", body: json({ disposition: "rework", dispositionNotes: "Rework the affected part." })
  });
  assert.equal(disposition.status, 200);
  const close = await request(`/api/v1/quality/non-conformances/${ncId}/close`, { method: "PATCH" });
  assert.equal(close.status, 200);

  const entries = await AuditLedgerEntry.find({ organizationId }).sort({ sequence: 1 }).lean();
  const actions = entries.map(entry => entry.action);
  assert.deepEqual(actions, [
    "auth.registered",
    "quality_plan.created",
    "quality_inspection.created",
    "quality_inspection.completed",
    "corrective_action.created",
    "corrective_action.status_changed",
    "corrective_action.status_changed",
    "corrective_action.status_changed",
    "non_conformance.dispositioned",
    "non_conformance.closed"
  ]);
  assert.equal(await AuditOutbox.countDocuments({ organizationId }), entries.length);
  const verification = await verifyAuditChain(organizationId);
  assert.equal(verification.valid, true);
  assert.equal(verification.checkedEntries, 10);
});
