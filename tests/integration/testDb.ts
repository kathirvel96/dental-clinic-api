import dotenv from 'dotenv';
import type { Pool } from 'pg';
import { createPool } from '../../src/db/pool';

function normalizeDbUrl(raw: string): string {
  const trimmed = raw.trim();
  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol === 'postgresql:' ? 'postgres:' : parsed.protocol;
    const port = parsed.port || '5432';
    const pathname = parsed.pathname.replace(/\/+$/, '');
    const params = Array.from(parsed.searchParams.entries())
      .sort(([aKey, aVal], [bKey, bVal]) =>
        aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey),
      )
      .map(([k, v]) => `${k}=${v}`)
      .join('&');

    return `${protocol}//${parsed.username}:${parsed.password}@${parsed.hostname.toLowerCase()}:${port}${pathname}?${params}`;
  } catch {
    return trimmed;
  }
}

/**
 * Validate TEST_DATABASE_URL strictly and refuse to run if missing or matching DATABASE_URL.
 */
export function assertSafeTestDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const testUrl = env.TEST_DATABASE_URL?.trim();
  if (!testUrl) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Integration tests require TEST_DATABASE_URL and will never fall back to DATABASE_URL.',
    );
  }

  if (!testUrl.startsWith('postgres://') && !testUrl.startsWith('postgresql://')) {
    throw new Error(
      'TEST_DATABASE_URL must be a valid postgres:// or postgresql:// connection string.',
    );
  }

  const prodUrl = env.DATABASE_URL?.trim();
  if (prodUrl && normalizeDbUrl(testUrl) === normalizeDbUrl(prodUrl)) {
    throw new Error(
      'Refusing to run tests: TEST_DATABASE_URL matches DATABASE_URL. Tests must use an isolated test database.',
    );
  }

  return testUrl;
}

export function createTestPoolFromEnv(): Pool {
  dotenv.config();
  const testDatabaseUrl = assertSafeTestDatabaseUrl(process.env);
  return createPool(testDatabaseUrl);
}
