import { createHmac, timingSafeEqual } from "node:crypto";

export interface AuditCheckpointPayload {
  organizationId: string;
  sequence: number;
  headHash: string;
  keyId: string;
  algorithm: "HMAC-SHA256";
  signedAt: string;
}

export function signAuditCheckpoint(payload: AuditCheckpointPayload, secret: string): string {
  if (secret.length < 32) throw new Error("Audit checkpoint signing key must contain at least 32 characters.");
  return createHmac("sha256", secret).update(JSON.stringify(payload)).digest("hex");
}

export function verifyAuditCheckpoint(payload: AuditCheckpointPayload, signature: string, secret: string): boolean {
  if (secret.length < 32 || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = Buffer.from(signAuditCheckpoint(payload, secret), "hex");
  const actual = Buffer.from(signature, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export interface ExternalAuditAnchor {
  publishCheckpoint(checkpoint: AuditCheckpointPayload & { signature: string }): Promise<{ receiptId: string }>;
}

export async function publishCheckpointToExternalAnchor(
  checkpoint: AuditCheckpointPayload & { signature: string },
  anchor: ExternalAuditAnchor
): Promise<{ receiptId: string }> {
  const result = await anchor.publishCheckpoint(checkpoint);
  if (!result.receiptId || result.receiptId.length > 200) throw new Error("External anchor returned an invalid receipt identifier.");
  return result;
}
