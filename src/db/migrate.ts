import fs from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';
import { loadDatabaseUrl } from '../config/env';
import { createPool, withTransaction } from './pool';

function resolveMigrationsDir(): string {
  const localDir = path.resolve(__dirname, 'migrations');
  return localDir;
}

async function readMigrationsDir(): Promise<{ dir: string; files: string[] }> {
  const candidates = [
    resolveMigrationsDir(),
    path.resolve(process.cwd(), 'src', 'db', 'migrations'),
  ];

  for (const candidate of candidates) {
    try {
      const entries = await fs.readdir(candidate);
      const sqlFiles = entries.filter((name) => name.endsWith('.sql')).sort();
      if (sqlFiles.length > 0) {
        return { dir: candidate, files: sqlFiles };
      }
    } catch {
      // Try next candidate directory.
    }
  }

  throw new Error('Could not locate SQL migration files');
}

export async function runMigrations(pool: Pool): Promise<string[]> {
  const { dir, files } = await readMigrationsDir();
  const applied: string[] = [];

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  for (const filename of files) {
    const existing = await pool.query<{ filename: string }>(
      'SELECT filename FROM schema_migrations WHERE filename = $1',
      [filename],
    );
    if (existing.rowCount && existing.rowCount > 0) {
      continue;
    }

    const sql = await fs.readFile(path.join(dir, filename), 'utf8');
    await withTransaction(pool, async (client) => {
      await client.query(sql);
      await client.query(
        'INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING',
        [filename],
      );
    });
    applied.push(filename);
  }

  return applied;
}

async function main(): Promise<void> {
  const databaseUrl = loadDatabaseUrl();
  const pool = createPool(databaseUrl);
  try {
    const applied = await runMigrations(pool);
    if (applied.length === 0) {
      console.log('No pending migrations.');
    } else {
      console.log(`Applied migrations: ${applied.join(', ')}`);
    }
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
}
