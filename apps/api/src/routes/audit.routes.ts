import { Router } from "express";
import { z } from "zod";
import { authenticate, requireRoles } from "../middleware/auth.middleware.js";
import { AuditLedgerEntry } from "../models/audit-ledger.model.js";
import { verifyAuditChain } from "../services/audit-ledger.service.js";

export const auditRouter = Router();
auditRouter.use(authenticate, requireRoles("owner", "admin"));
auditRouter.get("/verify", async (req, res, next) => {
  try {
    const verification = await verifyAuditChain(req.auth!.organizationId);
    res.status(verification.valid ? 200 : 409).json({ success: verification.valid, data: { verification } });
  } catch (error) { next(error); }
});
auditRouter.get("/", async (req, res, next) => {
  try {
    const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50), beforeSequence: z.coerce.number().int().positive().optional() }).parse(req.query);
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId };
    if (query.beforeSequence) filter.sequence = { $lt: query.beforeSequence };
    const entries = await AuditLedgerEntry.find(filter).sort({ sequence: -1 }).limit(query.limit).lean();
    res.json({ success: true, data: { entries, nextBeforeSequence: entries.length === query.limit ? entries[entries.length - 1]?.sequence : null } });
  } catch (error) { next(error); }
});
