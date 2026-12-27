import { Router } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { authenticate, requireRoles } from "../middleware/auth.middleware.js";
import { AuditCheckpoint } from "../models/audit-checkpoint.model.js";
import { AuditLedgerEntry, AuditLedgerHead } from "../models/audit-ledger.model.js";
import { AuditOutbox } from "../models/audit-outbox.model.js";
import { AUDIT_GENESIS_HASH } from "../services/audit-ledger.service.js";
import { signAuditCheckpoint, verifyAuditCheckpoint, verifyCheckpointAgainstEntries } from "../services/audit-checkpoint.service.js";
import { evaluateAuditOutboxHealth } from "../services/audit-outbox-health.service.js";

export const auditIntegrationRouter = Router();
auditIntegrationRouter.use(authenticate, requireRoles("owner", "admin"));

auditIntegrationRouter.post("/checkpoints", async (req, res, next) => {
  try {
    if (!env.AUDIT_CHECKPOINT_SIGNING_KEY) {
      res.status(503).json({ success: false, error: { code: "CHECKPOINT_SIGNING_NOT_CONFIGURED", message: "Configure AUDIT_CHECKPOINT_SIGNING_KEY before creating signed checkpoints." } });
      return;
    }
    const head = await AuditLedgerHead.findOne({ organizationId: req.auth!.organizationId }).lean();
    const signedAt = new Date();
    const payload = {
      organizationId: req.auth!.organizationId,
      sequence: head?.sequence ?? 0,
      headHash: head?.lastHash ?? AUDIT_GENESIS_HASH,
      keyId: env.AUDIT_CHECKPOINT_KEY_ID,
      algorithm: "HMAC-SHA256" as const,
      signedAt: signedAt.toISOString()
    };
    const existing = await AuditCheckpoint.findOne({
      organizationId: req.auth!.organizationId,
      sequence: payload.sequence
    }).lean();
    if (existing) {
      const existingPayload = {
        organizationId: String(existing.organizationId),
        sequence: existing.sequence,
        headHash: existing.headHash,
        keyId: existing.keyId,
        algorithm: "HMAC-SHA256" as const,
        signedAt: existing.signedAt.toISOString()
      };
      if (!verifyAuditCheckpoint(existingPayload, existing.signature, env.AUDIT_CHECKPOINT_SIGNING_KEY)) {
        res.status(409).json({ success: false, error: { code: "CHECKPOINT_ALREADY_EXISTS", message: "A checkpoint exists for this sequence but cannot be verified with the active signing key." } });
        return;
      }
      res.status(200).json({ success: true, data: { checkpoint: existing, exportPayload: { ...existingPayload, signature: existing.signature } } });
      return;
    }
    const signature = signAuditCheckpoint(payload, env.AUDIT_CHECKPOINT_SIGNING_KEY);
    const [checkpoint] = await AuditCheckpoint.create([{
      organizationId: req.auth!.organizationId,
      sequence: payload.sequence,
      headHash: payload.headHash,
      keyId: payload.keyId,
      algorithm: payload.algorithm,
      signature,
      signedAt
    }]);
    res.status(201).json({ success: true, data: { checkpoint, exportPayload: { ...payload, signature } } });
  } catch (error) { next(error); }
});

auditIntegrationRouter.get("/checkpoints", async (req, res, next) => {
  try {
    const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(25) }).parse(req.query);
    const checkpoints = await AuditCheckpoint.find({ organizationId: req.auth!.organizationId })
      .sort({ sequence: -1 }).limit(query.limit).lean();
    res.json({ success: true, data: { checkpoints } });
  } catch (error) { next(error); }
});

auditIntegrationRouter.post("/checkpoints/:checkpointId/verify", async (req, res, next) => {
  try {
    if (!env.AUDIT_CHECKPOINT_SIGNING_KEY) {
      res.status(503).json({ success: false, error: { code: "CHECKPOINT_SIGNING_NOT_CONFIGURED", message: "Configure AUDIT_CHECKPOINT_SIGNING_KEY before verifying signed checkpoints." } });
      return;
    }
    const checkpoint = await AuditCheckpoint.findOne({
      _id: req.params.checkpointId,
      organizationId: req.auth!.organizationId
    }).lean();
    if (!checkpoint) {
      res.status(404).json({ success: false, error: { code: "CHECKPOINT_NOT_FOUND", message: "The checkpoint was not found in this organization." } });
      return;
    }
    const signatureValid = verifyAuditCheckpoint({
      organizationId: String(checkpoint.organizationId),
      sequence: checkpoint.sequence,
      headHash: checkpoint.headHash,
      keyId: checkpoint.keyId,
      algorithm: "HMAC-SHA256",
      signedAt: checkpoint.signedAt.toISOString()
    }, checkpoint.signature, env.AUDIT_CHECKPOINT_SIGNING_KEY);
    const ledgerRows = await AuditLedgerEntry.find({
      organizationId: req.auth!.organizationId,
      sequence: { $lte: checkpoint.sequence }
    }).sort({ sequence: 1 }).lean();
    const entries = ledgerRows.map(entry => ({
      organizationId: String(entry.organizationId),
      sequence: entry.sequence,
      actorUserId: String(entry.actorUserId),
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      requestId: entry.requestId ?? null,
      occurredAt: entry.occurredAt.toISOString(),
      metadata: entry.metadata as Record<string, string | number | boolean | null>,
      previousHash: entry.previousHash,
      hash: entry.hash
    }));
    const ledgerValid = verifyCheckpointAgainstEntries({
      organizationId: String(checkpoint.organizationId),
      sequence: checkpoint.sequence,
      headHash: checkpoint.headHash
    }, entries);
    const valid = signatureValid && ledgerValid;
    res.status(valid ? 200 : 409).json({
      success: valid,
      data: { valid, signatureValid, ledgerValid, sequence: checkpoint.sequence, keyId: checkpoint.keyId }
    });
  } catch (error) { next(error); }
});

auditIntegrationRouter.get("/outbox/health", async (req, res, next) => {
  try {
    const organizationId = req.auth!.organizationId;
    const now = new Date();
    const [pending, inFlight, delivered, failed, expiredLeases, oldestPending] = await Promise.all([
      AuditOutbox.countDocuments({ organizationId, status: "pending" }),
      AuditOutbox.countDocuments({ organizationId, status: "in_flight" }),
      AuditOutbox.countDocuments({ organizationId, status: "delivered" }),
      AuditOutbox.countDocuments({ organizationId, status: "failed" }),
      AuditOutbox.countDocuments({ organizationId, status: "in_flight", leaseUntil: { $lte: now } }),
      AuditOutbox.findOne({ organizationId, status: "pending" }).sort({ createdAt: 1 }).select("createdAt").lean()
    ]);
    const health = evaluateAuditOutboxHealth({
      pending, inFlight, delivered, failed, expiredLeases,
      oldestPendingAt: oldestPending?.createdAt ?? null,
      now
    });
    res.json({ success: true, data: { health } });
  } catch (error) { next(error); }
});

auditIntegrationRouter.get("/outbox", async (req, res, next) => {
  try {
    const query = z.object({
      limit: z.coerce.number().int().min(1).max(100).default(50),
      status: z.enum(["pending", "in_flight", "delivered", "failed"]).optional()
    }).parse(req.query);
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId };
    if (query.status) filter.status = query.status;
    const messages = await AuditOutbox.find(filter)
      .select("eventId eventType schemaVersion sequence status attempts availableAt leaseUntil deliveredAt receiptId lastErrorCode createdAt")
      .sort({ sequence: -1 }).limit(query.limit).lean();
    res.json({ success: true, data: { messages } });
  } catch (error) { next(error); }
});
