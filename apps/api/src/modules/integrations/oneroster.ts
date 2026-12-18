import { randomBytes } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { strToU8, unzipSync, zipSync } from 'fflate';
import {
  courseEnrollments,
  courses,
  users,
  withTenantContext,
  type Database,
} from '@comclass/db';
import type {
  OneRosterApplyResponse,
  OneRosterImportInput,
  OneRosterPreviewResponse,
} from '@comclass/contracts';
import { parseRosterTable } from './roster.js';
import { csvCell, loadPublishedGradebook } from './grades.js';

interface OneRosterWarning {
  file: string;
  row: number;
  message: string;
}

interface OneRosterUserRecord {
  sourcedId: string;
  role: 'student' | 'teacher';
  email: string;
  displayName: string;
  username: string;
}

interface OneRosterClassRecord {
  sourcedId: string;
  title: string;
  classCode: string;
}

interface OneRosterEnrollmentRecord {
  sourcedId: string;
  classSourcedId: string;
  userSourcedId: string;
  role: 'student' | 'teacher';
}

function rowsToObjects(text: string): Array<{ row: number; values: Record<string, string> }> {
  const parsed = parseRosterTable(text);
  return parsed.rows.map((row) => ({
    row: row.row,
    values: Object.fromEntries(
      parsed.headers.map((header, index) => [header.trim(), (row.cells[index] ?? '').trim()]),
    ),
  }));
}

function decodeText(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
}

export function extractOneRosterFiles(input: OneRosterImportInput): {
  users: string;
  classes: string;
  enrollments: string;
} {
  if (input.zipBase64) {
    let unzipped: Record<string, Uint8Array>;
    try {
      unzipped = unzipSync(Uint8Array.from(Buffer.from(input.zipBase64, 'base64')));
    } catch {
      throw new Error('OneRoster ZIP 格式錯誤');
    }
    const find = (name: string) => {
      const entry = Object.entries(unzipped).find(
        ([path]) => path === name || path.endsWith(`/${name}`),
      );
      return entry ? decodeText(entry[1]) : '';
    };
    return { users: find('users.csv'), classes: find('classes.csv'), enrollments: find('enrollments.csv') };
  }
  return {
    users: input.files?.users ?? '',
    classes: input.files?.classes ?? '',
    enrollments: input.files?.enrollments ?? '',
  };
}

function parseUsersCsv(text: string): { records: OneRosterUserRecord[]; warnings: OneRosterWarning[] } {
  const records: OneRosterUserRecord[] = [];
  const warnings: OneRosterWarning[] = [];
  const seen = new Set<string>();
  for (const row of rowsToObjects(text)) {
    const sourcedId = row.values.sourcedId ?? row.values.sourcedid ?? '';
    const roleRaw = (row.values.role ?? '').toLowerCase();
    const status = (row.values.status ?? 'active').toLowerCase();
    if (!sourcedId) {
      warnings.push({ file: 'users.csv', row: row.row, message: '缺少 sourcedId，已略過' });
      continue;
    }
    if (status === 'tobedeleted') continue;
    if (seen.has(sourcedId)) {
      warnings.push({ file: 'users.csv', row: row.row, message: `sourcedId ${sourcedId} 重複，已略過` });
      continue;
    }
    if (!['student', 'teacher', 'administrator'].includes(roleRaw)) {
      warnings.push({ file: 'users.csv', row: row.row, message: `不支援的角色 ${roleRaw || '空白'}，已略過` });
      continue;
    }
    seen.add(sourcedId);
    const given = row.values.givenName ?? '';
    const family = row.values.familyName ?? '';
    const displayName = `${given} ${family}`.trim() || row.values.username || sourcedId;
    const email = (row.values.email || row.values.username || `${sourcedId}@oneroster.local`).toLowerCase();
    records.push({
      sourcedId,
      role: roleRaw === 'student' ? 'student' : 'teacher',
      email,
      displayName,
      username: row.values.username ?? email,
    });
  }
  return { records, warnings };
}

function parseClassesCsv(text: string): { records: OneRosterClassRecord[]; warnings: OneRosterWarning[] } {
  const records: OneRosterClassRecord[] = [];
  const warnings: OneRosterWarning[] = [];
  const seen = new Set<string>();
  for (const row of rowsToObjects(text)) {
    const sourcedId = row.values.sourcedId ?? '';
    const status = (row.values.status ?? 'active').toLowerCase();
    if (!sourcedId) {
      warnings.push({ file: 'classes.csv', row: row.row, message: '缺少 sourcedId，已略過' });
      continue;
    }
    if (status === 'tobedeleted') continue;
    if (seen.has(sourcedId)) {
      warnings.push({ file: 'classes.csv', row: row.row, message: `sourcedId ${sourcedId} 重複，已略過` });
      continue;
    }
    seen.add(sourcedId);
    records.push({
      sourcedId,
      title: row.values.title || row.values.classCode || sourcedId,
      classCode: row.values.classCode ?? '',
    });
  }
  return { records, warnings };
}

function parseEnrollmentsCsv(text: string): { records: OneRosterEnrollmentRecord[]; warnings: OneRosterWarning[] } {
  const records: OneRosterEnrollmentRecord[] = [];
  const warnings: OneRosterWarning[] = [];
  const seen = new Set<string>();
  for (const row of rowsToObjects(text)) {
    const sourcedId = row.values.sourcedId ?? '';
    const classSourcedId = row.values.classSourcedId ?? '';
    const userSourcedId = row.values.userSourcedId ?? '';
    const roleRaw = (row.values.role ?? 'student').toLowerCase();
    const status = (row.values.status ?? 'active').toLowerCase();
    if (status === 'tobedeleted') continue;
    if (!classSourcedId || !userSourcedId) {
      warnings.push({ file: 'enrollments.csv', row: row.row, message: '缺少 classSourcedId 或 userSourcedId，已略過' });
      continue;
    }
    if (sourcedId && seen.has(sourcedId)) {
      warnings.push({ file: 'enrollments.csv', row: row.row, message: `sourcedId ${sourcedId} 重複，已略過` });
      continue;
    }
    if (sourcedId) seen.add(sourcedId);
    if (!['student', 'teacher', 'co_teacher'].includes(roleRaw)) {
      warnings.push({ file: 'enrollments.csv', row: row.row, message: `不支援的修課角色 ${roleRaw}，已略過` });
      continue;
    }
    records.push({
      sourcedId: sourcedId || `${classSourcedId}:${userSourcedId}`,
      classSourcedId,
      userSourcedId,
      role: roleRaw === 'student' ? 'student' : 'teacher',
    });
  }
  return { records, warnings };
}

function randomEnrollCode(): string {
  return randomBytes(4).toString('hex').toUpperCase().slice(0, 6);
}

export async function previewOneRoster(
  db: Database,
  input: { orgId: string; userId: string; request: OneRosterImportInput },
): Promise<OneRosterPreviewResponse> {
  const files = extractOneRosterFiles(input.request);
  const parsedUsers = parseUsersCsv(files.users);
  const parsedClasses = parseClassesCsv(files.classes);
  const parsedEnrollments = parseEnrollmentsCsv(files.enrollments);
  return withTenantContext(db, { orgId: input.orgId, userId: input.userId }, async (tx) => {
    const existingUsers = await tx
      .select({ id: users.id, email: users.email, sourcedId: users.sourcedId })
      .from(users)
      .where(eq(users.orgId, input.orgId));
    const existingCourses = await tx
      .select({ id: courses.id, sourcedId: courses.sourcedId })
      .from(courses)
      .where(eq(courses.orgId, input.orgId));
    const existingEnrollments = await tx
      .select({ courseId: courseEnrollments.courseId, userId: courseEnrollments.userId })
      .from(courseEnrollments)
      .where(eq(courseEnrollments.orgId, input.orgId));
    const userKeys = new Set(
      existingUsers.flatMap((row) => [row.sourcedId, row.email].filter(Boolean) as string[]),
    );
    const courseKeys = new Set(existingCourses.map((row) => row.sourcedId).filter(Boolean) as string[]);
    const enrollmentKeys = new Set(existingEnrollments.map((row) => `${row.courseId}|${row.userId}`));
    let estimatedNewUsers = 0;
    let estimatedUpdatedUsers = 0;
    let estimatedNewCourses = 0;
    let estimatedNewEnrollments = 0;
    for (const user of parsedUsers.records) {
      if (userKeys.has(user.sourcedId) || userKeys.has(user.email)) estimatedUpdatedUsers += 1;
      else estimatedNewUsers += 1;
    }
    for (const cls of parsedClasses.records) {
      if (!courseKeys.has(cls.sourcedId)) estimatedNewCourses += 1;
    }
    for (const enrollment of parsedEnrollments.records) {
      const userKey =
        existingUsers.find((u) => u.sourcedId === enrollment.userSourcedId)?.id ?? enrollment.userSourcedId;
      const courseKey =
        existingCourses.find((c) => c.sourcedId === enrollment.classSourcedId)?.id ??
        enrollment.classSourcedId;
      if (!enrollmentKeys.has(`${courseKey}|${userKey}`)) estimatedNewEnrollments += 1;
    }
    return {
      users: parsedUsers.records.length,
      classes: parsedClasses.records.length,
      enrollments: parsedEnrollments.records.length,
      warnings: [...parsedUsers.warnings, ...parsedClasses.warnings, ...parsedEnrollments.warnings],
      estimatedNewUsers,
      estimatedUpdatedUsers,
      estimatedNewCourses,
      estimatedNewEnrollments,
    };
  });
}

export async function applyOneRoster(
  db: Database,
  input: { orgId: string; userId: string; request: OneRosterImportInput },
): Promise<OneRosterApplyResponse> {
  const files = extractOneRosterFiles(input.request);
  const parsedUsers = parseUsersCsv(files.users);
  const parsedClasses = parseClassesCsv(files.classes);
  const parsedEnrollments = parseEnrollmentsCsv(files.enrollments);
  return withTenantContext(db, { orgId: input.orgId, userId: input.userId }, async (tx) => {
    let createdUsers = 0;
    let updatedUsers = 0;
    let createdCourses = 0;
    let createdEnrollments = 0;
    const userBySourced = new Map<string, { id: string }>();
    const courseBySourced = new Map<string, { id: string }>();
    for (const record of parsedUsers.records) {
      const existing = await tx
        .select()
        .from(users)
        .where(and(eq(users.orgId, input.orgId), eq(users.sourcedId, record.sourcedId)))
        .limit(1);
      let user = existing[0];
      if (!user) {
        const byEmail = await tx
          .select()
          .from(users)
          .where(and(eq(users.orgId, input.orgId), eq(users.email, record.email)))
          .limit(1);
        if (byEmail[0]) {
          const updated = await tx
            .update(users)
            .set({ sourcedId: record.sourcedId, displayName: record.displayName, role: record.role })
            .where(eq(users.id, byEmail[0].id))
            .returning();
          user = updated[0]!;
          updatedUsers += 1;
        } else {
          const inserted = await tx
            .insert(users)
            .values({
              orgId: input.orgId,
              email: record.email,
              passwordHash: null,
              displayName: record.displayName,
              role: record.role,
              sourcedId: record.sourcedId,
            })
            .returning();
          user = inserted[0]!;
          createdUsers += 1;
        }
      } else if (user.displayName !== record.displayName || user.role !== record.role) {
        const updated = await tx
          .update(users)
          .set({ displayName: record.displayName, role: record.role })
          .where(eq(users.id, user.id))
          .returning();
        user = updated[0]!;
        updatedUsers += 1;
      }
      userBySourced.set(record.sourcedId, { id: user.id });
    }
    for (const record of parsedClasses.records) {
      const existing = await tx
        .select()
        .from(courses)
        .where(and(eq(courses.orgId, input.orgId), eq(courses.sourcedId, record.sourcedId)))
        .limit(1);
      let course = existing[0];
      if (!course) {
        let created: typeof courses.$inferSelect | undefined;
        for (let attempt = 0; attempt < 5 && !created; attempt += 1) {
          try {
            const inserted = await tx
              .insert(courses)
              .values({
                orgId: input.orgId,
                name: record.title,
                subject: input.request.defaultSubject,
                gradeBand: input.request.defaultGradeBand,
                academicTerm: input.request.defaultAcademicTerm,
                enrollCode: randomEnrollCode(),
                createdBy: input.userId,
                sourcedId: record.sourcedId,
              })
              .returning();
            created = inserted[0];
          } catch (error) {
            if (attempt === 4) throw error;
          }
        }
        course = created!;
        createdCourses += 1;
      }
      courseBySourced.set(record.sourcedId, { id: course.id });
    }
    for (const record of parsedEnrollments.records) {
      const user = userBySourced.get(record.userSourcedId);
      const course = courseBySourced.get(record.classSourcedId);
      if (!user || !course) continue;
      const existing = await tx
        .select({ id: courseEnrollments.id })
        .from(courseEnrollments)
        .where(
          and(
            eq(courseEnrollments.orgId, input.orgId),
            eq(courseEnrollments.courseId, course.id),
            eq(courseEnrollments.userId, user.id),
          ),
        )
        .limit(1);
      if (!existing[0]) {
        await tx.insert(courseEnrollments).values({
          orgId: input.orgId,
          courseId: course.id,
          userId: user.id,
          courseRole: record.role,
        });
        createdEnrollments += 1;
      }
    }
    return {
      users: parsedUsers.records.length,
      classes: parsedClasses.records.length,
      enrollments: parsedEnrollments.records.length,
      warnings: [...parsedUsers.warnings, ...parsedClasses.warnings, ...parsedEnrollments.warnings],
      estimatedNewUsers: createdUsers,
      estimatedUpdatedUsers: updatedUsers,
      estimatedNewCourses: createdCourses,
      estimatedNewEnrollments: createdEnrollments,
      createdUsers,
      updatedUsers,
      createdCourses,
      createdEnrollments,
    };
  });
}

export async function exportOneRoster(
  db: Database,
  input: { orgId: string; userId: string; courseId: string; bom: boolean },
): Promise<Buffer | null> {
  const gradebook = await loadPublishedGradebook(db, {
    orgId: input.orgId,
    userId: input.userId,
    courseId: input.courseId,
  });
  if (!gradebook) return null;
  const bom = input.bom ? '\uFEFF' : '';
  const lineItemsHeader = [
    'sourcedId',
    'status',
    'dateLastModified',
    'title',
    'description',
    'assignDate',
    'dueDate',
    'classSourcedId',
    'categorySourcedId',
    'resultValueMin',
    'resultValueMax',
  ];
  const lineItemsRows = gradebook.columns.map((column) =>
    [
      column.distributionId,
      'active',
      new Date().toISOString(),
      column.title,
      '',
      '',
      '',
      gradebook.course.id,
      '',
      '0',
      String(column.maxScore),
    ]
      .map(csvCell)
      .join(','),
  );
  const lineItemsCsv = `${bom}${[lineItemsHeader.map(csvCell).join(','), ...lineItemsRows].join('\r\n')}\r\n`;
  const resultsHeader = [
    'sourcedId',
    'status',
    'dateLastModified',
    'lineItemSourcedId',
    'studentSourcedId',
    'score',
    'scoreDate',
    'comment',
  ];
  const resultsRows = gradebook.entries
    .filter((entry) => entry.finalScore !== null)
    .map((entry) =>
      [
        entry.gradeEntryId,
        'active',
        entry.updatedAt.toISOString(),
        entry.distributionId,
        entry.studentId,
        String(entry.finalScore),
        entry.updatedAt.toISOString(),
        '',
      ]
        .map(csvCell)
        .join(','),
    );
  const resultsCsv = `${bom}${[resultsHeader.map(csvCell).join(','), ...resultsRows].join('\r\n')}\r\n`;
  const zip = zipSync({
    'lineItems.csv': strToU8(lineItemsCsv),
    'results.csv': strToU8(resultsCsv),
  });
  return Buffer.from(zip);
}
