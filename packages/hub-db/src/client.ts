import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.js';

export type HubDatabase = NodePgDatabase<typeof schema>;

export interface HubDbHandle {
  db: HubDatabase;
  pool: Pool;
}

export function createHubDb(connectionString: string): HubDbHandle {
  const pool = new Pool({ connectionString });
  return { db: drizzle(pool, { schema }), pool };
}
