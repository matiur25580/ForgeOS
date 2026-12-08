import { createHash } from "node:crypto";
import { omitUndefined } from "../utils/omit-undefined.js";
import mongoose, { type ClientSession } from "mongoose";
import { AuditLedgerEntry, AuditLedgerHead } from "../models/audit-ledger.model.js";
import { AuditOutbox } from "../models/audit-outbox.model.js";

export const AUDIT_GENESIS_HASH = "0".repeat(64);
export interface AuditInput {
  organizationId: string;
  actorUserId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  requestId?: string | undefined;
  metadata?: Record<string, string | number | boolean | null>;
  occurredAt?: Date;
}
export interface AuditHashPayload {
  organizationId: string;
  sequence: number;
  actorUserId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  requestId: string | null;
  occurredAt: string;
  metadata: Record<string, string | number | boolean | null>;
  previousHash: string;
}
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonicalize(item)]));
  }
  return value;
}
export function normalizeAuditMetadata(metadata: AuditInput["metadata"] = {}): Record<string, string | number | boolean | null> {
  const entries = Object.entries(metadata);
  if (entries.length > 20) throw new Error("Audit metadata may contain at most 20 fields.");
  const normalized: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of entries) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(key) || /(password|secret|token|cookie|authorization|email|phone|address)/i.test(key)) {
      throw new Error("Audit metadata contains a prohibited or invalid field.");
    }
    if (typeof value === "string" && value.length > 200) throw new Error("Audit metadata strings are limited to 200 characters.");
    if (!(typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value === null) || (typeof value === "number" && !Number.isFinite(value))) {
      throw new Error("Audit metadata values must be finite scalar values.");
    }
    normalized[key] = value;
  }
  return normalized;
}
export function calculateAuditHash(payload: AuditHashPayload): string {
  return createHash("sha256").update(JSON.stringify(canonicalize(payload))).digest("hex");
}
function payloadFromEntry(entry: {
  organizationId: unknown; sequence: number; actorUserId: unknown; action: string; resourceType: string;
  resourceId: string; requestId?: string | null; occurredAt: Date | string;
  metadata?: Record<string, string | number | boolean | null>; previousHash: string;
}): AuditHashPayload {
  return {
    organizationId: String(entry.organizationId), sequence: entry.sequence, actorUserId: String(entry.actorUserId),
    action: entry.action, resourceType: entry.resourceType, resourceId: entry.resourceId,
    requestId: entry.requestId ?? null, occurredAt: new Date(entry.occurredAt).toISOString(),
    metadata: normalizeAuditMetadata(entry.metadata ?? {}), previousHash: entry.previousHash
  };
}
export async function appendAuditEntry(input: AuditInput, session: ClientSession): Promise<void> {
  const metadata = normalizeAuditMetadata(input.metadata);
  const organizationId = new mongoose.Types.ObjectId(input.organizationId);
  const actorUserId = new mongoose.Types.ObjectId(input.actorUserId);
  const head = await AuditLedgerHead.findOneAndUpdate(
    { organizationId },
    { $setOnInsert: { sequence: 0, lastHash: AUDIT_GENESIS_HASH } },
    { upsert: true, new: true, session, setDefaultsOnInsert: true }
  );
  if (!head) throw new Error("Unable to initialize the tenant audit ledger.");
  const occurredAt = input.occurredAt ?? new Date();
  const sequence = head.sequence + 1;
  const payload: AuditHashPayload = {
    organizationId: String(organizationId), sequence, actorUserId: String(actorUserId),
    action: input.action, resourceType: input.resourceType, resourceId: input.resourceId,
    requestId: input.requestId ?? null, occurredAt: occurredAt.toISOString(), metadata,
    previousHash: head.lastHash
  };
  const hash = calculateAuditHash(payload);
  await AuditLedgerEntry.create(omitUndefined([{
    organizationId, sequence, actorUserId, action: input.action, resourceType: input.resourceType,
    resourceId: input.resourceId, requestId: input.requestId, occurredAt, metadata,
    previousHash: head.lastHash, hash
  }]), { session });
  await AuditOutbox.create([{
    organizationId,
    eventId: `audit:${String(organizationId)}:${sequence}`,
    eventType: "audit.entry.appended",
    schemaVersion: 1,
    sequence,
    payload: {
      auditHash: hash,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      actorUserId: String(actorUserId),
      occurredAt
    },
    status: "pending",
    attempts: 0,
    availableAt: occurredAt
  }], { session });
  const updated = await AuditLedgerHead.updateOne(
    { _id: head._id, sequence: head.sequence, lastHash: head.lastHash },
    { $set: { sequence, lastHash: hash } },
    { session }
  );
  if (updated.modifiedCount !== 1) throw new Error("Concurrent audit ledger update detected; transaction must retry.");
}
export async function withMongoTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  let result: T | undefined;
  try {
    await session.withTransaction(async () => { result = await work(session); });
    if (result === undefined) throw new Error("Transaction completed without a result.");
    return result;
  } finally {
    await session.endSession();
  }
}
export function verifyAuditEntries(entries: readonly (AuditHashPayload & { hash: string })[]): { valid: boolean; checkedEntries: number; lastSequence: number; expectedHash: string } {
  let sequence = 0;
  let previousHash = AUDIT_GENESIS_HASH;
  for (const entry of entries) {
    sequence += 1;
    if (entry.sequence !== sequence || entry.previousHash !== previousHash) return { valid: false, checkedEntries: sequence - 1, lastSequence: sequence - 1, expectedHash: previousHash };
    if (calculateAuditHash(payloadFromEntry(entry)) !== entry.hash) return { valid: false, checkedEntries: sequence, lastSequence: sequence, expectedHash: previousHash };
    previousHash = entry.hash;
  }
  return { valid: true, checkedEntries: sequence, lastSequence: sequence, expectedHash: previousHash };
}
export async function verifyAuditChain(organizationId: string): Promise<{ valid: boolean; checkedEntries: number; lastSequence: number; expectedHash: string; actualHeadHash: string | null }> {
  const cursor = AuditLedgerEntry.find({ organizationId }).sort({ sequence: 1 }).lean().cursor();
  let sequence = 0;
  let previousHash = AUDIT_GENESIS_HASH;
  let valid = true;
  for await (const entry of cursor) {
    sequence += 1;
    if (entry.sequence !== sequence || entry.previousHash !== previousHash) { valid = false; break; }
    let expected: string;
    try { expected = calculateAuditHash(payloadFromEntry(entry)); } catch { valid = false; break; }
    if (expected !== entry.hash) { valid = false; break; }
    previousHash = entry.hash;
  }
  const head = await AuditLedgerHead.findOne({ organizationId }).lean();
  if (head && (head.sequence !== sequence || head.lastHash !== previousHash)) valid = false;
  if (!head && sequence > 0) valid = false;
  return { valid, checkedEntries: sequence, lastSequence: sequence, expectedHash: previousHash, actualHeadHash: head?.lastHash ?? null };
}
