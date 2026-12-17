import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';

const hubUrl =
  process.env.HUB_TEST_DATABASE_URL ??
  'postgres://comclass_hub_app:comclass_hub_app@127.0.0.1:5432/comclass_hub_test';
const schoolUrl =
  process.env.TEST_DATABASE_URL ??
  'postgres://comclass_app:comclass_app@127.0.0.1:5432/comclass_test';

describe('M9 Hub-Free DB：ADR-020 跨庫隔離與 CC/NC 約束', () => {
  const hub = new Pool({ connectionString: hubUrl });
  const userId = randomUUID();
  const resourceId = randomUUID();

  afterAll(async () => {
    await hub.query('DELETE FROM hub_resources WHERE id = $1', [resourceId]).catch(() => undefined);
    await hub.query('DELETE FROM hub_users WHERE id = $1', [userId]).catch(() => undefined);
    await hub.end();
  });

  it('comclass_hub_app 無法連線查詢校內 comclass_test，comclass_app 無法查詢 Hub DB', async () => {
    await expect(
      (async () => {
        const client = new Pool({
          connectionString: hubUrl.replace('/comclass_hub_test', '/comclass_test'),
        });
        try {
          await client.query('SELECT 1 FROM organizations LIMIT 1');
        } finally {
          await client.end().catch(() => undefined);
        }
      })(),
    ).rejects.toThrow();

    await expect(
      (async () => {
        const client = new Pool({
          connectionString: schoolUrl.replace('/comclass_test', '/comclass_hub_test'),
        });
        try {
          await client.query('SELECT 1 FROM hub_users LIMIT 1');
        } finally {
          await client.end().catch(() => undefined);
        }
      })(),
    ).rejects.toThrow();
  });

  it('14 張 Hub 表存在且 CC BY-NC-SA / external_embed_only 不可 commerce_eligible', async () => {
    const tables = (
      await hub.query<{ relname: string }>(
        `SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'`,
      )
    ).rows.map((row) => row.relname);
    for (const table of [
      'hub_users',
      'hub_resources',
      'hub_content_versions',
      'hub_resource_taxonomy',
      'hub_video_checkpoints',
      'hub_media_assets',
      'hub_collections',
      'hub_collection_items',
      'hub_bookmarks',
      'hub_learner_progress',
      'hub_practice_reviews',
      'hub_takedown_cases',
      'hub_contributor_credits',
      'hub_partner_applications',
    ]) {
      expect(tables, table).toContain(table);
    }
    await hub.query(
      `INSERT INTO hub_users (id, email, password_hash, display_name, role)
       VALUES ($1, $2, 'test-hash', '測試教師', 'creator')`,
      [userId, `hub-test-${userId}@example.tw`],
    );
    for (const license of ['cc_by_nc_sa', 'external_embed_only']) {
      await expect(
        hub.query(
          `INSERT INTO hub_resources (id, author_id, slug, resource_type, title, license_type, commerce_eligible)
           VALUES ($1, $2, $3, 'lesson_pack', '違規商業標記', $4, true)`,
          [randomUUID(), userId, `bad-${license}-${randomUUID()}`, license],
        ),
      ).rejects.toThrow();
    }
  });
});
