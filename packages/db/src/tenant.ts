import { sql } from 'drizzle-orm';
import type { Database } from './client.js';

export interface TenantContext {
  orgId: string;
  userId: string | null;
}

type TransactionCallback = Parameters<Database['transaction']>[0];
export type TenantTransaction = Parameters<TransactionCallback>[0];

export async function withTenantContext<T>(
  db: Database,
  ctx: TenantContext,
  fn: (tx: TenantTransaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.current_org_id', ${ctx.orgId}, true)`);
    await tx.execute(sql`SELECT set_config('app.current_user_id', ${ctx.userId ?? ''}, true)`);
    return fn(tx);
  });
}
