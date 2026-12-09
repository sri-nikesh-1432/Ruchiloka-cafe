import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';

export interface RlsActorContext {
  id: string;
  staff?: {
    isSuperAdmin: boolean;
    branchId?: string | null;
    permissions: string[];
  } | null;
}

/**
 * Executes a database unit of work inside a transaction with PostgreSQL
 * transaction-local RLS GUC settings (`set_config(..., true)`).
 * Pooled connections never leak authorization state across requests.
 */
export async function runWithRbacContext<T>(
  actor: RlsActorContext | null | undefined,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  branchOverride?: string | null
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    if (typeof (tx as unknown as { $executeRaw?: unknown }).$executeRaw === 'function') {
      const userId = actor?.id ?? '';
      const isSuperAdmin = actor?.staff?.isSuperAdmin ? 'true' : 'false';
      const resolvedBranchId = isSuperAdmin
        ? (branchOverride ?? actor?.staff?.branchId ?? '')
        : (actor?.staff?.branchId ?? '');
      const permsCsv = (actor?.staff?.permissions ?? []).join(',');

      await tx.$executeRaw`
        SELECT
          set_config('app.current_user_id', ${userId}, true),
          set_config('app.is_super_admin', ${isSuperAdmin}, true),
          set_config('app.branch_id', ${resolvedBranchId}, true),
          set_config('app.permissions', ${permsCsv}, true),
          set_config('app.rls_bypass', 'false', true)
      `;
    }
    return fn(tx);
  });
}

/**
 * Executes trusted internal system operations (auth session resolution,
 * invitation token verification, initial owner bootstrap, and CLI seeding)
 * inside a transaction with `app.rls_bypass = 'true'`.
 */
export async function runWithSystemRls<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    if (typeof (tx as unknown as { $executeRaw?: unknown }).$executeRaw === 'function') {
      await tx.$executeRaw`
        SELECT
          set_config('app.current_user_id', '', true),
          set_config('app.is_super_admin', 'false', true),
          set_config('app.branch_id', '', true),
          set_config('app.permissions', '', true),
          set_config('app.rls_bypass', 'true', true)
      `;
    }
    return fn(tx);
  });
}
