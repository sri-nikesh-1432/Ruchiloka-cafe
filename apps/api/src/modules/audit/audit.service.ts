import { prisma } from '../../lib/prisma';

export async function recordAuditLog(params: {
  actorUserId?: string | null;
  actorEmail?: string | null;
  branchId?: string | null;
  branchName?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: unknown;
  beforeJson?: unknown;
  afterJson?: unknown;
  ipAddress?: string | null;
}) {
  try {
    await prisma.auditLog.create({
      data: {
        actorUserId: params.actorUserId ?? null,
        actorEmail: params.actorEmail ?? null,
        branchId: params.branchId ?? null,
        branchName: params.branchName ?? null,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId ?? null,
        metadataJson: params.metadata ? (params.metadata as object) : undefined,
        beforeJson: params.beforeJson ? (params.beforeJson as object) : undefined,
        afterJson: params.afterJson ? (params.afterJson as object) : undefined,
        ipAddress: params.ipAddress ?? null,
      },
    });
  } catch (err) {
    console.error('[AuditLog] Failed to persist audit log:', err);
  }
}
