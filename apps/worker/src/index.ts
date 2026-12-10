import { createDb } from '@comclass/db';
import { parseEnv } from '@comclass/contracts';
import { startImpactWorker, startImportWorker, startMediaWorker } from './queue.js';

const env = parseEnv(process.env);
const { db, pool } = createDb(env.DATABASE_URL);

const media = await startMediaWorker({ db });
const importer = await startImportWorker({ db });
const impact = await startImpactWorker({ db });

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`worker shutting down: ${signal}`);
  const errors: unknown[] = [];
  await Promise.all([
    media.close().catch((error) => errors.push(error)),
    importer.worker.close().catch((error) => errors.push(error)),
    impact.worker.close().catch((error) => errors.push(error)),
  ]);
  await pool.end().catch((error) => errors.push(error));
  if (errors.length > 0) {
    console.error('shutdown errors', errors);
    process.exit(1);
  }
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
