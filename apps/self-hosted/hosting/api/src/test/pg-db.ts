import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';

const DB_DIR = join(fileURLToPath(new URL('.', import.meta.url)), '../../../db');

/** A stand-in for db/client on a real Postgres engine (PGlite) with the deployed schema. */
export async function createPgDb() {
  const pg = new PGlite({ extensions: { uuid_ossp } });
  await pg.exec(readFileSync(join(DB_DIR, 'init.sql'), 'utf8'));
  for (const file of readdirSync(join(DB_DIR, 'migrations')).filter((f) => f.endsWith('.sql')).sort()) {
    await pg.exec(readFileSync(join(DB_DIR, 'migrations', file), 'utf8'));
  }
  const query = async (text: string, params?: unknown[]) => {
    const result = await pg.query<Record<string, unknown>>(text, params);
    return { rows: result.rows, rowCount: result.rows.length || result.affectedRows || 0 };
  };
  const db = {
    query,
    queryOne: async (text: string, params?: unknown[]) => (await query(text, params)).rows[0] ?? null,
    queryAll: async (text: string, params?: unknown[]) => (await query(text, params)).rows,
    transaction: async <T>(run: (client: { query: typeof query }) => Promise<T>): Promise<T> => {
      await pg.exec('BEGIN');
      try {
        const result = await run({ query });
        await pg.exec('COMMIT');
        return result;
      } catch (error) {
        await pg.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return { pg, db };
}
