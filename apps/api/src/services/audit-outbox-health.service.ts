export type AuditOutboxHealthState = "healthy" | "degraded" | "attention_required";

export interface AuditOutboxHealthInput {
  pending: number; inFlight: number; delivered: number; failed: number; expiredLeases: number;
  oldestPendingAt: Date | null; now?: Date; pendingWarningMs?: number;
}

export interface AuditOutboxHealth {
  state: AuditOutboxHealthState;
  counts: { pending: number; inFlight: number; delivered: number; failed: number; expiredLeases: number };
  oldestPendingAgeMs: number | null; evaluatedAt: string;
}

export function evaluateAuditOutboxHealth(input: AuditOutboxHealthInput): AuditOutboxHealth {
  const now = input.now ?? new Date();
  const oldestPendingAgeMs = input.oldestPendingAt ? Math.max(0, now.getTime() - input.oldestPendingAt.getTime()) : null;
  const warningMs = input.pendingWarningMs ?? 5 * 60_000;
  const hasBacklog = oldestPendingAgeMs !== null && oldestPendingAgeMs > warningMs;
  const state: AuditOutboxHealthState = input.failed > 0 || input.expiredLeases > 0 ? "attention_required" : hasBacklog ? "degraded" : "healthy";
  return { state, counts: { pending: input.pending, inFlight: input.inFlight, delivered: input.delivered, failed: input.failed, expiredLeases: input.expiredLeases }, oldestPendingAgeMs, evaluatedAt: now.toISOString() };
}