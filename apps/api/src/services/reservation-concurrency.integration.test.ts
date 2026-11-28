import assert from "node:assert/strict";
import { after, test } from "node:test";
import mongoose, { Types } from "mongoose";
import { AuditLedgerEntry, AuditLedgerHead } from "../models/audit-ledger.model.js";
import { AuditOutbox } from "../models/audit-outbox.model.js";
import { appendAuditEntry, withMongoTransaction } from "./audit-ledger.service.js";

const integrationUri = process.env.FORGEOS_MONGODB_INTEGRATION_URI;
let connected = false;

after(async () => {
  if (connected) await mongoose.disconnect();
});

async function raceReservations(input: {
  resourceType: "asset" | "work_cell";
  resourceId: string;
  requestKinds: [string, string];
}) {
  const organizationId = new Types.ObjectId();
  const actorUserId = new Types.ObjectId();
  const reservations = mongoose.connection.collection("reservation_concurrency_fixtures");
  await AuditLedgerHead.init();
  await AuditLedgerEntry.init();
  await AuditOutbox.init();
  await AuditLedgerHead.create({ organizationId, sequence: 0, lastHash: "0".repeat(64) });

  let arrivals = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const waitForBothInitialAttempts = async () => {
    arrivals += 1;
    if (arrivals === 2) release();
    await gate;
  };

  const attempt = (requestKind: string) => {
    let firstAttempt = true;
    return withMongoTransaction(async session => {
      const now = new Date("2026-12-01T08:00:00.000Z");
      const end = new Date("2026-12-01T10:00:00.000Z");
      const conflict = await reservations.findOne({
        organizationId,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        startAt: { $lt: end },
        endAt: { $gt: now }
      }, { session });
      if (conflict) return { accepted: false, requestKind };

      // Force both first attempts to observe an empty reservation window.
      // The loser must be retried by MongoDB after the shared audit-head write
      // conflicts, then re-run the query and observe the committed reservation.
      if (firstAttempt) {
        firstAttempt = false;
        await waitForBothInitialAttempts();
      }

      await reservations.insertOne({
        _id: new Types.ObjectId(),
        organizationId,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        requestKind,
        startAt: now,
        endAt: end
      }, { session });
      await appendAuditEntry({
        organizationId: String(organizationId),
        actorUserId: String(actorUserId),
        action: "reservation_concurrency_test.created",
        resourceType: requestKind,
        resourceId: input.resourceId,
        metadata: { scenario: input.resourceType }
      }, session);
      return { accepted: true, requestKind };
    });
  };

  try {
    const results = await Promise.all(input.requestKinds.map(attempt));
    assert.equal(results.filter(result => result.accepted).length, 1, "exactly one overlapping reservation must commit");
    assert.equal(await reservations.countDocuments({ organizationId }), 1, "the database must contain only the winning reservation");
    const head = await AuditLedgerHead.findOne({ organizationId }).lean();
    assert.equal(head?.sequence, 1, "only the winning reservation may append an audit entry");
    assert.equal(await AuditLedgerEntry.countDocuments({ organizationId }), 1);
    assert.equal(await AuditOutbox.countDocuments({ organizationId }), 1);
  } finally {
    await reservations.deleteMany({ organizationId });
    await AuditOutbox.deleteMany({ organizationId });
    await AuditLedgerEntry.collection.deleteMany({ organizationId });
    await AuditLedgerHead.deleteMany({ organizationId });
  }
}

test("concurrent production and maintenance requests cannot reserve the same asset window", {
  skip: !integrationUri
}, async () => {
  if (!connected) {
    await mongoose.connect(integrationUri!);
    connected = true;
  }
  await raceReservations({
    resourceType: "asset",
    resourceId: "asset-race-fixture",
    requestKinds: ["production_schedule", "maintenance_downtime"]
  });
});

test("concurrent production requests cannot reserve the same work-cell window", {
  skip: !integrationUri
}, async () => {
  if (!connected) {
    await mongoose.connect(integrationUri!);
    connected = true;
  }
  await raceReservations({
    resourceType: "work_cell",
    resourceId: "CELL-RACE-FIXTURE",
    requestKinds: ["production_schedule", "production_schedule"]
  });
});
