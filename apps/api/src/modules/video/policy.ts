import { eq } from 'drizzle-orm';
import {
  DEFAULT_ORG_VIDEO_POLICY,
  OrgVideoPolicySchema,
  type OrgVideoPolicy,
} from '@comclass/contracts';
import { organizations, type TenantTransaction } from '@comclass/db';

export async function getOrgVideoPolicy(
  tx: TenantTransaction,
  orgId: string,
): Promise<OrgVideoPolicy> {
  const rows = await tx
    .select({ settingsJson: organizations.settingsJson })
    .from(organizations)
    .where(eq(organizations.id, orgId));
  const settings = rows[0]?.settingsJson ?? {};
  const parsed = OrgVideoPolicySchema.safeParse({
    ...DEFAULT_ORG_VIDEO_POLICY,
    ...(settings.videoPolicy as Record<string, unknown> | undefined),
  });
  return parsed.success ? parsed.data : DEFAULT_ORG_VIDEO_POLICY;
}

export async function saveOrgVideoPolicy(
  tx: TenantTransaction,
  orgId: string,
  policy: OrgVideoPolicy,
): Promise<void> {
  const rows = await tx
    .select({ settingsJson: organizations.settingsJson })
    .from(organizations)
    .where(eq(organizations.id, orgId));
  const settings = rows[0]?.settingsJson ?? {};
  await tx
    .update(organizations)
    .set({ settingsJson: { ...settings, videoPolicy: policy } })
    .where(eq(organizations.id, orgId));
}
