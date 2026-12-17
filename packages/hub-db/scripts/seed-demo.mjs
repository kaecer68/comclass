import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

const connectionString =
  process.env.HUB_DATABASE_URL ??
  'postgres://comclass_hub_app:comclass_hub_app@127.0.0.1:5432/comclass_hub_test';
const pool = new Pool({ connectionString });
try {
  const sqlPath = fileURLToPath(new URL('../seed/demo_resources.sql', import.meta.url));
  await pool.query(readFileSync(sqlPath, 'utf8'));
  console.log('hub demo seed complete');
} finally {
  await pool.end();
}
