import { Prisma, PrismaClient } from '@prisma/client';
import { resolveDatabaseConnectionUrl } from './netlifyEnv';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function getOrCreatePrismaClient(): PrismaClient {
  if (globalForPrisma.prisma) {
    return globalForPrisma.prisma;
  }

  const resolvedDatabaseUrl = resolveDatabaseConnectionUrl();
  const client = new PrismaClient({
    ...(resolvedDatabaseUrl ? { datasources: { db: { url: resolvedDatabaseUrl } } } : {}),
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
  globalForPrisma.prisma = client;
  return client;
}

export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = getOrCreatePrismaClient();
    const value = Reflect.get(client, prop, client);
    return typeof value === 'function' ? value.bind(client) : value;
  },
});

export interface RlsActorContext {
  id: string;
  staff?: {
    isSuperAdmin: boolean;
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
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    if (typeof (tx as unknown as { $executeRaw?: unknown }).$executeRaw === 'function') {
      const userId = actor?.id ?? '';
      const isSuperAdmin = actor?.staff?.isSuperAdmin ? 'true' : 'false';
      const permsCsv = (actor?.staff?.permissions ?? []).join(',');

      await tx.$executeRaw`
        SELECT
          set_config('app.current_user_id', ${userId}, true),
          set_config('app.is_super_admin', ${isSuperAdmin}, true),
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
          set_config('app.permissions', '', true),
          set_config('app.rls_bypass', 'true', true)
      `;
    }
    return fn(tx);
  });
}
