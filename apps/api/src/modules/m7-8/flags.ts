import { and, eq } from 'drizzle-orm';
import { moduleFlags, type TenantTransaction } from '@comclass/db';
import {
  DEFAULT_MODULE_FLAGS,
  ModuleFlagsPatchSchema,
  ModuleFlagsSchema,
  type ModuleFlags,
} from '@comclass/contracts';

export async function readOrgDefaultFlags(
  tx: TenantTransaction,
  orgId: string,
): Promise<ModuleFlags> {
  const rows = await tx
    .select({ flags: moduleFlags.flags })
    .from(moduleFlags)
    .where(and(eq(moduleFlags.orgId, orgId), eq(moduleFlags.scope, 'org')));
  const patch = ModuleFlagsPatchSchema.parse(rows[0]?.flags ?? {});
  return ModuleFlagsSchema.parse({ ...DEFAULT_MODULE_FLAGS, ...patch });
}

export async function readCourseFlags(
  tx: TenantTransaction,
  orgId: string,
  courseId: string,
) {
  const rows = await tx
    .select({ flags: moduleFlags.flags })
    .from(moduleFlags)
    .where(
      and(
        eq(moduleFlags.orgId, orgId),
        eq(moduleFlags.scope, 'course'),
        eq(moduleFlags.courseId, courseId),
      ),
    );
  return rows[0] ? ModuleFlagsPatchSchema.parse(rows[0].flags) : null;
}

export async function readEffectiveModuleFlags(
  tx: TenantTransaction,
  orgId: string,
  courseId?: string | null,
): Promise<ModuleFlags> {
  const org = await readOrgDefaultFlags(tx, orgId);
  const course = courseId ? await readCourseFlags(tx, orgId, courseId) : null;
  return ModuleFlagsSchema.parse({ ...org, ...(course ?? {}) });
}
