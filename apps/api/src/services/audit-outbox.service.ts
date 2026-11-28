import { randomUUID } from "node:crypto";
import { AuditOutbox } from "../models/audit-outbox.model.js";

export const MAX_AUDIT_DELIVERY_ATTEMPTS = 8;
export const AUDIT_DELIVERY_LEASE_MS = 30_000;

export interface AuditOutboxMessage {
  organizationId: string;
  eventId: string;
  eventType: "audit.entry.appended";
  schemaVersion: number;
  sequence: number;
  payload: {
    auditHash: string;
    action: string;
    resourceType: string;
    resourceId: string;
    actorUserId: string;
    occurredAt: Date;
  };
}
export interface AuditEventPublisher {
  publish(message: AuditOutboxMessage): Promise<{ receiptId?: string } | void>;
}

export function auditRetryDelayMs(attempt: number): number {
  const boundedAttempt = Math.max(1, Math.min(attempt, MAX_AUDIT_DELIVERY_ATTEMPTS));
  return Math.min(60 * 60 * 1000, 1_000 * (2 ** (boundedAttempt - 1)));
}

export async function claimAuditOutboxMessage(organizationId: string, now = new Date()) {
  const leaseToken = randomUUID();
  const message = await AuditOutbox.findOneAndUpdate(
    {
      organizationId,
      $or: [
        { status: "pending", availableAt: { $lte: now } },
        { status: "in_flight", leaseUntil: { $lte: now } }
      ]
    },
    {
      $set: { status: "in_flight", leaseUntil: new Date(now.getTime() + AUDIT_DELIVERY_LEASE_MS), leaseToken },
      $inc: { attempts: 1 }
    },
    { new: true, sort: { sequence: 1 } }
  ).lean();
  if (!message) return null;
  if (!message.payload) throw new Error("Audit outbox message is missing its immutable payload.");
  const envelope: AuditOutboxMessage = {
    organizationId: String(message.organizationId),
    eventId: message.eventId,
    eventType: message.eventType,
    schemaVersion: message.schemaVersion,
    sequence: message.sequence,
    payload: {
      auditHash: message.payload.auditHash,
      action: message.payload.action,
      resourceType: message.payload.resourceType,
      resourceId: message.payload.resourceId,
      actorUserId: message.payload.actorUserId,
      occurredAt: message.payload.occurredAt
    }
  };
  return { message: envelope, outboxId: String(message._id), leaseToken, attempts: message.attempts };
}

export async function deliverAuditOutboxBatch(
  organizationId: string,
  publisher: AuditEventPublisher,
  limit = 25
): Promise<{ claimed: number; delivered: number; deferred: number }> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("Outbox batch limit must be between 1 and 100.");
  let claimed = 0;
  let delivered = 0;
  let deferred = 0;
  while (claimed < limit) {
    const item = await claimAuditOutboxMessage(organizationId);
    if (!item) break;
    claimed += 1;
    try {
      const receipt = await publisher.publish(item.message);
      const receiptId = receipt && typeof receipt === "object" ? receipt.receiptId : undefined;
      const acknowledgement = await AuditOutbox.updateOne(
        { _id: item.outboxId, organizationId, status: "in_flight", leaseToken: item.leaseToken },
        { $set: { status: "delivered", deliveredAt: new Date(), receiptId, leaseUntil: null, leaseToken: null, lastErrorCode: null } }
      );
      if (acknowledgement.modifiedCount === 1) delivered += 1;
      else deferred += 1;
    } catch (error) {
      const exhausted = item.attempts >= MAX_AUDIT_DELIVERY_ATTEMPTS;
      const errorCode = error instanceof Error ? error.name.slice(0, 80) : "PublisherError";
      await AuditOutbox.updateOne(
        { _id: item.outboxId, organizationId, status: "in_flight", leaseToken: item.leaseToken },
        { $set: {
          status: exhausted ? "failed" : "pending",
          availableAt: new Date(Date.now() + auditRetryDelayMs(item.attempts)),
          leaseUntil: null,
          leaseToken: null,
          lastErrorCode: errorCode
        } }
      );
      deferred += 1;
    }
  }
  return { claimed, delivered, deferred };
}
