import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface HubSeedQueryable {
  query(text: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

export const DEMO_HUB_RESOURCE_SLUGS = [
  'seed-lis-newton-inertia',
  'seed-phet-canva-fractions',
  'seed-google-slides-water',
  'seed-mit-ocw-calculus',
] as const;

export async function seedHubDemoData(db: HubSeedQueryable): Promise<{ seeded: string[] }> {
  const sqlPath = fileURLToPath(new URL('../seed/demo_resources.sql', import.meta.url));
  const sql = readFileSync(sqlPath, 'utf8');
  await db.query(sql);
  return { seeded: [...DEMO_HUB_RESOURCE_SLUGS] };
}
