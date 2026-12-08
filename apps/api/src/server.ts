import { createDb } from '@comclass/db';
import { parseEnv } from '@comclass/contracts';
import { buildApiApp } from './app.js';

const env = parseEnv(process.env);
const { db, pool } = createDb(env.DATABASE_URL);
const app = buildApiApp({
  db,
  jwtSecret: env.JWT_SECRET,
  corsOrigin: env.CORS_ORIGIN,
  allowRegistration: env.ALLOW_REGISTRATION,
  logger: env.NODE_ENV === 'production',
});

async function shutdown(signal: string) {
  app.log.info({ signal }, '關閉 API 服務');
  await app.close();
  await pool.end();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ port: env.PORT, host: '0.0.0.0' });
