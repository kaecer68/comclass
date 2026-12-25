import { createHash } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import {
  assignmentDistributions,
  assignments,
  courseEnrollments,
  courses,
  gradeEntries,
  lessons,
  users,
  withTenantContext,
  type Database,
} from '@comclass/db';
import { createZip, type ZipEntry } from './zip.js';

export interface PublishedGradeColumn {
  distributionId: string;
  assignmentId: string;
  title: string;
  maxScore: number;
  curriculumCodes: string[];
}

export interface PublishedGradeStudent {
  id: string;
  name: string;
  email: string;
  seatLabel: string;
}

export interface PublishedGradeEntry {
  gradeEntryId: string;
  distributionId: string;
  studentId: string;
  finalScore: number | null;
  updatedAt: Date;
}

export interface PublishedGradebook {
  course: { id: string; name: string; subject: string; gradeBand: string; academicTerm: string };
  students: PublishedGradeStudent[];
  columns: PublishedGradeColumn[];
  scores: Map<string, number>;
  entries: PublishedGradeEntry[];
}

function seatLabelOf(student: { id: string; name: string; email: string }, fallback: number): string {
  const local = student.email.split('@')[0] ?? '';
  const fromEmail = local.match(/(\d{1,3})$/);
  if (fromEmail) return String(Number(fromEmail[1]));
  const fromName = student.name.match(/^(\d{1,3})/);
  if (fromName) return String(Number(fromName[1]));
  return String(fallback);
}

export async function loadPublishedGradebook(
  db: Database,
  input: { orgId: string; userId: string; courseId: string },
): Promise<PublishedGradebook | null> {
  return withTenantContext(db, { orgId: input.orgId, userId: input.userId }, async (tx) => {
    const courseRows = await tx
      .select()
      .from(courses)
      .where(and(eq(courses.id, input.courseId), eq(courses.orgId, input.orgId)));
    const course = courseRows[0];
    if (!course) return null;
    const studentRows = await tx
      .select({ id: users.id, name: users.displayName, email: users.email })
      .from(courseEnrollments)
      .innerJoin(users, eq(users.id, courseEnrollments.userId))
      .where(
        and(
          eq(courseEnrollments.orgId, input.orgId),
          eq(courseEnrollments.courseId, course.id),
          eq(courseEnrollments.courseRole, 'student'),
        ),
      );
    const students = studentRows
      .map((student, index) => ({
        ...student,
        seatLabel: seatLabelOf(student, index + 1),
      }))
      .sort((left, right) => {
        const seatDiff = Number(left.seatLabel) - Number(right.seatLabel);
        if (Number.isFinite(seatDiff) && seatDiff !== 0) return seatDiff;
        return left.email.localeCompare(right.email);
      });
    const distributionRows = await tx
      .select({
        distributionId: assignmentDistributions.id,
        assignmentId: assignments.id,
        title: assignments.title,
        maxScore: assignments.maxScore,
        lessonId: assignments.lessonId,
        gradesPublishedAt: assignmentDistributions.gradesPublishedAt,
      })
      .from(assignmentDistributions)
      .innerJoin(assignments, eq(assignments.id, assignmentDistributions.assignmentId))
      .where(
        and(
          eq(assignmentDistributions.orgId, input.orgId),
          eq(assignmentDistributions.courseId, course.id),
        ),
      );
    const publishedDistributions = distributionRows.filter(
      (row) => row.gradesPublishedAt !== null,
    );
    const lessonIds = [
      ...new Set(
        publishedDistributions
          .map((row) => row.lessonId)
          .filter((id): id is string => typeof id === 'string'),
      ),
    ];
    const lessonMap = new Map<string, string[]>();
    if (lessonIds.length > 0) {
      const lessonRows = await tx
        .select({ id: lessons.id, astJson: lessons.astJson })
        .from(lessons)
        .where(inArray(lessons.id, lessonIds));
      for (const row of lessonRows) {
        const blocks = Array.isArray(row.astJson?.blocks) ? row.astJson.blocks : [];
        const codes = blocks.flatMap((block) =>
          Array.isArray(block.curriculumCodes) ? block.curriculumCodes : [],
        );
        lessonMap.set(row.id, [...new Set(codes)]);
      }
    }
    const columns: PublishedGradeColumn[] = publishedDistributions.map((row) => ({
      distributionId: row.distributionId,
      assignmentId: row.assignmentId,
      title: row.title,
      maxScore: Number(row.maxScore),
      curriculumCodes: row.lessonId ? (lessonMap.get(row.lessonId) ?? []) : [],
    }));
    const scores = new Map<string, number>();
    const publishedEntries: PublishedGradeEntry[] = [];
    if (columns.length > 0) {
      const entries = await tx
        .select({
          id: gradeEntries.id,
          distributionId: gradeEntries.distributionId,
          studentId: gradeEntries.studentId,
          finalScore: gradeEntries.finalScore,
          updatedAt: gradeEntries.updatedAt,
        })
        .from(gradeEntries)
        .where(
          and(
            eq(gradeEntries.orgId, input.orgId),
            inArray(
              gradeEntries.distributionId,
              columns.map((column) => column.distributionId),
            ),
            eq(gradeEntries.gradingStatus, 'published'),
          ),
        );
      for (const entry of entries) {
        const score = entry.finalScore === null ? null : Number(entry.finalScore);
        if (score !== null) {
          scores.set(`${entry.distributionId}|${entry.studentId}`, score);
        }
        publishedEntries.push({
          gradeEntryId: entry.id,
          distributionId: entry.distributionId,
          studentId: entry.studentId,
          finalScore: score,
          updatedAt: entry.updatedAt,
        });
      }
    }
    return {
      course: {
        id: course.id,
        name: course.name,
        subject: course.subject,
        gradeBand: course.gradeBand,
        academicTerm: course.academicTerm,
      },
      students,
      columns,
      scores,
      entries: publishedEntries,
    };
  });
}

export function neutralizeCsvFormula(value: string): string {
  if (/^[\s]*[=+\-@\t\r]/.test(value)) return `'${value}`;
  return value;
}

export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const raw = typeof value === 'number' ? String(value) : neutralizeCsvFormula(value);
  if (/[",\n\r]/.test(raw)) return `"${raw.replace(/"/g, '""')}"`;
  return raw;
}

export function gradebookToCsv(
  gradebook: PublishedGradebook,
  mode: 'standard' | 'quanyi' | 'xinhe' = 'standard',
): string {
  const header =
    mode === 'standard'
      ? ['學生編號', '座號', '姓名', 'Email', ...gradebook.columns.map((column) => column.title), '總分', '平均']
      : ['座號', '姓名', ...gradebook.columns.map((column) => column.title), '總分'];
  const lines = [header.map(csvCell).join(',')];
  for (const student of gradebook.students) {
    const values = gradebook.columns.map(
      (column) => gradebook.scores.get(`${column.distributionId}|${student.id}`) ?? null,
    );
    const numeric = values.filter((value): value is number => typeof value === 'number');
    const total = numeric.reduce((sum, value) => sum + value, 0);
    const average = numeric.length > 0 ? Number((total / numeric.length).toFixed(2)) : null;
    const row =
      mode === 'standard'
        ? [
            student.id,
            student.seatLabel,
            student.name,
            student.email,
            ...values.map((value) => value ?? ''),
            numeric.length > 0 ? Number(total.toFixed(2)) : '',
            average ?? '',
          ]
        : [student.seatLabel, student.name, ...values.map((value) => value ?? ''), numeric.length > 0 ? Number(total.toFixed(2)) : ''];
    lines.push(row.map(csvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function columnName(index: number): string {
  let result = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

export function buildXlsx(rows: Array<Array<string | number | null>>, sheetName = '成績'): Buffer {
  const sheetRows = rows
    .map((row, rowIndex) => {
      const cells = row
        .map((cell, colIndex) => {
          const ref = `${columnName(colIndex)}${rowIndex + 1}`;
          if (typeof cell === 'number' && Number.isFinite(cell)) {
            return `<c r="${ref}"><v>${cell}</v></c>`;
          }
          const value = cell === null || cell === undefined ? '' : String(cell);
          return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(value)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowIndex + 1}">${cells}</row>`;
    })
    .join('');
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`;
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escapeXml(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`;
  return createZip([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rootRels },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRels },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml },
  ]);
}

export function gradebookToXlsx(gradebook: PublishedGradebook): Buffer {
  const header = [
    '學生編號',
    '座號',
    '姓名',
    'Email',
    ...gradebook.columns.map((column) => column.title),
    '總分',
    '平均',
  ];
  const rows: Array<Array<string | number | null>> = [header];
  for (const student of gradebook.students) {
    const values = gradebook.columns.map(
      (column) => gradebook.scores.get(`${column.distributionId}|${student.id}`) ?? null,
    );
    const numeric = values.filter((value): value is number => typeof value === 'number');
    const total = numeric.length > 0 ? Number(numeric.reduce((sum, value) => sum + value, 0).toFixed(2)) : null;
    const average = numeric.length > 0 ? Number((numeric.reduce((sum, value) => sum + value, 0) / numeric.length).toFixed(2)) : null;
    rows.push([student.id, student.seatLabel, student.name, student.email, ...values, total, average]);
  }
  return buildXlsx(rows, '成績');
}

export function buildClassArchive(gradebook: PublishedGradebook): {
  zip: Buffer;
  manifest: Array<{ path: string; sha256: string; bytes: number }>;
} {
  const rosterCsv = [
    '座號,姓名,Email',
    ...gradebook.students.map((student) =>
      [student.seatLabel, student.name, student.email].map(csvCell).join(','),
    ),
  ].join('\r\n');
  const gradesCsv = gradebookToCsv(gradebook, 'standard');
  const summary = [
    `# ${gradebook.course.name} 班級歸檔摘要`,
    '',
    `- 科目：${gradebook.course.subject}`,
    `- 年級：${gradebook.course.gradeBand}`,
    `- 學期：${gradebook.course.academicTerm}`,
    `- 學生數：${gradebook.students.length}`,
    `- 已發布成績欄位：${gradebook.columns.length}`,
    '',
    '## 已發布成績欄位',
    ...(gradebook.columns.length > 0
      ? gradebook.columns.map(
          (column, index) =>
            `${index + 1}. ${column.title}（滿分 ${column.maxScore}；已統一發布）`,
        )
      : ['（尚無已發布成績）']),
    '',
    '## 隱私說明',
    '- 本封包僅包含教師已統一發布（published）的成績，不含 draft／returned 或未發布分數。',
    '- 學生個資僅供校內歸檔使用；請依學校個資保存政策管理。',
    '',
  ].join('\n');
  const files: Array<{ path: string; content: string }> = [
    { path: 'roster.csv', content: `\uFEFF${rosterCsv}\r\n` },
    { path: 'grades.csv', content: `\uFEFF${gradesCsv}` },
    { path: 'assignments-summary.md', content: summary },
  ];
  const manifest = files.map((file) => {
    const data = Buffer.from(file.content, 'utf8');
    return {
      path: file.path,
      sha256: createHash('sha256').update(data).digest('hex'),
      bytes: data.length,
    };
  });
  const entries: ZipEntry[] = [
    ...files.map((file) => ({ name: file.path, data: file.content })),
    { name: 'manifest.json', data: `${JSON.stringify({ files: manifest }, null, 2)}\n` },
  ];
  return { zip: createZip(entries), manifest };
}
