/**
 * Synchronizes runtime environment variables between Netlify Functions v2 (`Netlify.env`),
 * Netlify Database (`@netlify/database`), and Node `process.env` before Prisma or config
 * singletons initialize.
 */
export function resolveNetlifyRuntimeEnvVar(key: string): string | undefined {
  const fromProcess = process.env[key]?.trim();
  if (fromProcess) return fromProcess;

  const netlifyGlobal = globalThis as {
    Netlify?: { env?: { get?: (name: string) => string | undefined } };
  };
  const fromNetlify = netlifyGlobal.Netlify?.env?.get?.(key)?.trim();
  if (fromNetlify) {
    process.env[key] = fromNetlify;
    return fromNetlify;
  }

  return undefined;
}

export function resolveDatabaseConnectionUrl(): string | undefined {
  const direct =
    resolveNetlifyRuntimeEnvVar('DATABASE_URL') ||
    resolveNetlifyRuntimeEnvVar('NETLIFY_DB_URL');
  if (direct) {
    if (!process.env.DATABASE_URL) process.env.DATABASE_URL = direct;
    if (!process.env.NETLIFY_DB_URL) process.env.NETLIFY_DB_URL = direct;
    return direct;
  }
  return undefined;
}
