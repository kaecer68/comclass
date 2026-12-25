import { randomBytes } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  courseEnrollments,
  courses,
  users,
  withTenantContext,
  type Database,
} from '@comclass/db';
import type {
  RosterImportRequest,
  RosterImportWarning,
  RosterPreviewResponse,
  RosterApplyResponse,
} from '@comclass/contracts';
import { hashPassword } from '../auth/password.js';

type CanonicalField = 'className' | 'seatNo' | 'studentId' | 'name' | 'email' | 'role';
type CourseRole = 'student' | 'teacher' | 'co_teacher';

export interface RosterRecord {
  row: number;
  className: string;
  seatNo: string;
  studentId: string;
  name: string;
  email: string;
  role: CourseRole;
}

const FIELD_SYNONYMS: Record<CanonicalField, string[]> = {
  className: ['班級', '年班', '班級名稱', '班', 'class', 'classname'],
  seatNo: ['座號', '號', 'seat', 'seatno'],
  studentId: ['學號', '學號碼', 'studentid', 'studentno', 'student_id'],
  name: ['姓名', '名字', 'name', 'studentname'],
  email: ['帳號', 'email', 'e-mail', '電子郵件', '帳號email', '帳號/email', 'account'],
  role: ['角色', '身份', '身分', 'role'],
};

const FIELD_LABELS: Record<CanonicalField, string> = {
  className: '班級',
  seatNo: '座號',
  studentId: '學號',
  name: '姓名',
  email: '帳號／Email',
  role: '角色',
};

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '').replace(/[()（）]/g, '');
}

export function decodeRosterContent(input: {
  content?: string;
  contentBase64?: string;
  encoding?: 'auto' | 'utf-8' | 'big5';
}): { text: string; encodingUsed: 'utf-8' | 'big5' } {
  const encoding = input.encoding ?? 'auto';
  if (typeof input.contentBase64 === 'string' && input.contentBase64.length > 0) {
    const bytes = Buffer.from(input.contentBase64, 'base64');
    if (encoding === 'big5') {
      return { text: new TextDecoder('big5').decode(bytes), encodingUsed: 'big5' };
    }
    if (encoding === 'utf-8') {
      return { text: new TextDecoder('utf-8').decode(bytes), encodingUsed: 'utf-8' };
    }
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return { text: text.replace(/^\uFEFF/, ''), encodingUsed: 'utf-8' };
    } catch {
      return { text: new TextDecoder('big5').decode(bytes), encodingUsed: 'big5' };
    }
  }
  const text = (input.content ?? '').replace(/^\uFEFF/, '');
  return { text, encodingUsed: encoding === 'big5' ? 'big5' : 'utf-8' };
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  if (delimiter === '\t') return line.split('\t').map((cell) => cell.trim());
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!;
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === delimiter && !quoted) {
      cells.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseRosterTable(text: string): {
  headers: string[];
  rows: Array<{ row: number; cells: string[] }>;
  delimiter: '\t' | ',';
} {
  const lines = text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((line) => line.trim().length > 0);
  if (lines.length === 0) return { headers: [], rows: [], delimiter: ',' };
  const first = lines[0]!;
  const delimiter: '\t' | ',' =
    (first.match(/\t/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? '\t' : ',';
  const headers = splitDelimitedLine(first, delimiter);
  const rows = lines.slice(1).map((line, index) => ({
    row: index + 2,
    cells: splitDelimitedLine(line, delimiter),
  }));
  return { headers, rows, delimiter };
}

export function detectRosterMapping(
  headers: string[],
  customMapping?: Record<string, string>,
): Record<CanonicalField, string> {
  const normalizedHeaders = headers.map((header) => ({ header, normalized: normalizeHeader(header) }));
  const mapping = {} as Record<CanonicalField, string>;
  for (const field of Object.keys(FIELD_SYNONYMS) as CanonicalField[]) {
    const customKey = Object.entries(customMapping ?? {}).find(
      ([key]) => key === field || FIELD_SYNONYMS[field].includes(normalizeHeader(key)),
    );
    if (customKey) {
      const found = normalizedHeaders.find(
        (item) => normalizeHeader(customKey[1]) === item.normalized,
      );
      if (found) {
        mapping[field] = found.header;
        continue;
      }
    }
    const found = normalizedHeaders.find((item) =>
      FIELD_SYNONYMS[field].includes(item.normalized),
    );
    if (found) mapping[field] = found.header;
  }
  return mapping;
}

function mapRole(raw: string): CourseRole {
  const normalized = raw.trim().toLowerCase();
  if (/協同|co_?teacher/.test(normalized)) return 'co_teacher';
  if (/教師|老師|導師|teacher|staff/.test(normalized)) return 'teacher';
  return 'student';
}

export interface NormalizedRoster {
  mapping: Record<CanonicalField, string>;
  records: RosterRecord[];
  warnings: RosterImportWarning[];
  totalRows: number;
  validRows: number;
}

export function normalizeRoster(
  text: string,
  options: {
    columnMapping?: Record<string, string>;
    defaultCourseName?: string;
  } = {},
): NormalizedRoster {
  const { headers, rows } = parseRosterTable(text);
  const mapping = detectRosterMapping(headers, options.columnMapping);
  const warnings: RosterImportWarning[] = [];
  const seenStudentIds = new Map<string, number>();
  const seenEmails = new Map<string, number>();
  const records: RosterRecord[] = [];
  const headerIndex = new Map(headers.map((header, index) => [header, index]));
  const valueOf = (cells: string[], field: CanonicalField): string => {
    const header = mapping[field];
    if (!header) return '';
    return (cells[headerIndex.get(header) ?? -1] ?? '').trim();
  };
  for (const row of rows) {
    const name = valueOf(row.cells, 'name');
    const studentId = valueOf(row.cells, 'studentId');
    const rawEmail = valueOf(row.cells, 'email');
    const email = (rawEmail || (studentId ? `${studentId}@student.local` : '')).toLowerCase();
    const className = valueOf(row.cells, 'className') || options.defaultCourseName || '';
    if (!name) {
      warnings.push({ row: row.row, field: 'name', message: '缺少姓名，已略過此列' });
      continue;
    }
    if (!studentId && !rawEmail) {
      warnings.push({
        row: row.row,
        field: 'email',
        message: '缺少學號與 Email，無法建立帳號，已略過此列',
      });
      continue;
    }
    if (studentId && seenStudentIds.has(studentId)) {
      warnings.push({
        row: row.row,
        field: 'studentId',
        message: `學號 ${studentId} 重複（首次出現於第 ${seenStudentIds.get(studentId)} 列），已略過`,
      });
      continue;
    }
    if (email && seenEmails.has(email)) {
      warnings.push({
        row: row.row,
        field: 'email',
        message: `Email ${email} 重複（首次出現於第 ${seenEmails.get(email)} 列），已略過`,
      });
      continue;
    }
    if (!className) {
      warnings.push({
        row: row.row,
        field: 'className',
        message: '缺少班級，將使用預設班級名稱',
      });
    }
    if (studentId) seenStudentIds.set(studentId, row.row);
    if (email) seenEmails.set(email, row.row);
    records.push({
      row: row.row,
      className,
      seatNo: valueOf(row.cells, 'seatNo'),
      studentId,
      name,
      email,
      role: mapRole(valueOf(row.cells, 'role')),
    });
  }
  return {
    mapping,
    records,
    warnings,
    totalRows: rows.length,
    validRows: records.length,
  };
}

function randomEnrollCode(): string {
  return randomBytes(4).toString('hex').toUpperCase().slice(0, 6);
}

export async function previewRoster(
  db: Database,
  input: { orgId: string; userId: string; request: RosterImportRequest },
): Promise<RosterPreviewResponse> {
  const decoded = decodeRosterContent(input.request);
  const normalized = normalizeRoster(decoded.text, {
    columnMapping: input.request.columnMapping,
    defaultCourseName: input.request.defaultCourseName,
  });
  return withTenantContext(db, { orgId: input.orgId, userId: input.userId }, async (tx) => {
    const existingUsers = await tx
      .select({ email: users.email })
      .from(users)
      .where(eq(users.orgId, input.orgId));
    const existingUserEmails = new Set(existingUsers.map((row) => row.email.toLowerCase()));
    const existingCourses = await tx
      .select({ id: courses.id, name: courses.name, academicTerm: courses.academicTerm })
      .from(courses)
      .where(eq(courses.orgId, input.orgId));
    const courseKeys = new Set(existingCourses.map((row) => `${row.name}|${row.academicTerm}`));
    const existingEnrollments = await tx
      .select({ courseId: courseEnrollments.courseId, userId: courseEnrollments.userId })
      .from(courseEnrollments)
      .where(eq(courseEnrollments.orgId, input.orgId));
    const enrollmentKeys = new Set(
      existingEnrollments.map((row) => `${row.courseId}|${row.userId}`),
    );
    const userEmailToId = new Map(
      (
        await tx
          .select({ id: users.id, email: users.email })
          .from(users)
          .where(eq(users.orgId, input.orgId))
      ).map((row) => [row.email.toLowerCase(), row.id]),
    );
    const courseMap = new Map(existingCourses.map((row) => [`${row.name}|${row.academicTerm}`, row.id]));
    let estimatedNewUsers = 0;
    let estimatedUpdatedUsers = 0;
    let estimatedNewCourses = 0;
    let estimatedNewEnrollments = 0;
    const seenNewCourses = new Set<string>();
    const seenNewEnrollments = new Set<string>();
    for (const record of normalized.records) {
      const courseName = record.className || input.request.defaultCourseName || '匯入班級';
      const courseKey = `${courseName}|${input.request.defaultAcademicTerm}`;
      if (existingUserEmails.has(record.email)) estimatedUpdatedUsers += 1;
      else estimatedNewUsers += 1;
      if (!courseKeys.has(courseKey) && !seenNewCourses.has(courseKey)) {
        estimatedNewCourses += 1;
        seenNewCourses.add(courseKey);
      }
      const userId = userEmailToId.get(record.email) ?? `new:${record.email}`;
      const courseId = courseMap.get(courseKey) ?? `new:${courseKey}`;
      const enrollmentKey = `${courseId}|${userId}`;
      if (!enrollmentKeys.has(enrollmentKey) && !seenNewEnrollments.has(enrollmentKey)) {
        estimatedNewEnrollments += 1;
        seenNewEnrollments.add(enrollmentKey);
      }
    }
    return {
      detectedColumns: parseRosterTable(decoded.text).headers,
      mapping: normalized.mapping,
      totalRows: normalized.totalRows,
      validRows: normalized.validRows,
      warnings: normalized.warnings,
      estimatedNewUsers,
      estimatedUpdatedUsers,
      estimatedNewCourses,
      estimatedNewEnrollments,
      courses: [
        ...new Set(
          normalized.records.map(
            (record) => record.className || input.request.defaultCourseName || '匯入班級',
          ),
        ),
      ],
      encodingUsed: decoded.encodingUsed,
    };
  });
}

export async function applyRoster(
  db: Database,
  input: { orgId: string; userId: string; request: RosterImportRequest },
): Promise<RosterApplyResponse> {
  const decoded = decodeRosterContent(input.request);
  const normalized = normalizeRoster(decoded.text, {
    columnMapping: input.request.columnMapping,
    defaultCourseName: input.request.defaultCourseName,
  });
  const fallbackHash = await hashPassword(randomBytes(24).toString('hex'));
  return withTenantContext(db, { orgId: input.orgId, userId: input.userId }, async (tx) => {
    const existingUsers = await tx
      .select({ id: users.id, email: users.email, role: users.role, displayName: users.displayName })
      .from(users)
      .where(eq(users.orgId, input.orgId));
    const userByEmail = new Map(existingUsers.map((row) => [row.email.toLowerCase(), row]));
    const existingCourses = await tx
      .select({ id: courses.id, name: courses.name, academicTerm: courses.academicTerm })
      .from(courses)
      .where(eq(courses.orgId, input.orgId));
    const courseByKey = new Map(
      existingCourses.map((row) => [`${row.name}|${row.academicTerm}`, row.id]),
    );
    const existingEnrollments = await tx
      .select({ courseId: courseEnrollments.courseId, userId: courseEnrollments.userId })
      .from(courseEnrollments)
      .where(eq(courseEnrollments.orgId, input.orgId));
    const enrollmentKeys = new Set(
      existingEnrollments.map((row) => `${row.courseId}|${row.userId}`),
    );
    let createdUsers = 0;
    let updatedUsers = 0;
    let createdCourses = 0;
    let createdEnrollments = 0;
    for (const record of normalized.records) {
      const desiredRole = record.role === 'student' ? 'student' : 'teacher';
      let user = userByEmail.get(record.email);
      if (!user) {
        const inserted = await tx
          .insert(users)
          .values({
            orgId: input.orgId,
            email: record.email,
            passwordHash: fallbackHash,
            displayName: record.name,
            role: desiredRole,
          })
          .returning({ id: users.id, email: users.email, role: users.role, displayName: users.displayName });
        user = inserted[0]!;
        userByEmail.set(record.email, user);
        createdUsers += 1;
      } else {
        const nextRole =
          user.role === 'org_admin' || user.role === 'super_admin' ? user.role : desiredRole;
        if (user.displayName !== record.name || user.role !== nextRole) {
          const updated = await tx
            .update(users)
            .set({ displayName: record.name, role: nextRole })
            .where(and(eq(users.id, user.id), eq(users.orgId, input.orgId)))
            .returning({ id: users.id, email: users.email, role: users.role, displayName: users.displayName });
          if (updated[0]) {
            user = updated[0];
            userByEmail.set(record.email, user);
            updatedUsers += 1;
          }
        }
      }
      const courseName = record.className || input.request.defaultCourseName || '匯入班級';
      const courseKey = `${courseName}|${input.request.defaultAcademicTerm}`;
      let courseId = courseByKey.get(courseKey);
      if (!courseId) {
        let created: { id: string } | undefined;
        for (let attempt = 0; attempt < 5 && !created; attempt += 1) {
          try {
            const inserted = await tx
              .insert(courses)
              .values({
                orgId: input.orgId,
                name: courseName,
                subject: input.request.defaultSubject,
                gradeBand: input.request.defaultGradeBand,
                academicTerm: input.request.defaultAcademicTerm,
                enrollCode: randomEnrollCode(),
                createdBy: input.userId,
              })
              .returning({ id: courses.id });
            created = inserted[0];
          } catch (error) {
            if (attempt === 4) throw error;
          }
        }
        courseId = created!.id;
        courseByKey.set(courseKey, courseId);
        createdCourses += 1;
      }
      const enrollmentKey = `${courseId}|${user.id}`;
      if (!enrollmentKeys.has(enrollmentKey)) {
        const courseRole: CourseRole = record.role;
        await tx
          .insert(courseEnrollments)
          .values({
            orgId: input.orgId,
            courseId,
            userId: user.id,
            courseRole,
          })
          .onConflictDoNothing();
        enrollmentKeys.add(enrollmentKey);
        createdEnrollments += 1;
      }
    }
    return {
      detectedColumns: parseRosterTable(decoded.text).headers,
      mapping: normalized.mapping,
      totalRows: normalized.totalRows,
      validRows: normalized.validRows,
      warnings: normalized.warnings,
      estimatedNewUsers: createdUsers,
      estimatedUpdatedUsers: updatedUsers,
      estimatedNewCourses: createdCourses,
      estimatedNewEnrollments: createdEnrollments,
      courses: [
        ...new Set(
          normalized.records.map(
            (record) => record.className || input.request.defaultCourseName || '匯入班級',
          ),
        ),
      ],
      encodingUsed: decoded.encodingUsed,
      createdUsers,
      updatedUsers,
      createdCourses,
      createdEnrollments,
    };
  });
}

export { FIELD_LABELS };
