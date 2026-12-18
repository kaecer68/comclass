import { createHash } from 'node:crypto';
import {
  PADS_ACTOR_HOMEPAGE,
  PADS_ALIGNMENT_EXTENSION_KEY,
  XapiStatementSchema,
  type XapiStatement,
  type XapiVersion,
} from '@comclass/contracts';

export interface XapiGradeEntryInput {
  gradeEntryId: string;
  studentId: string;
  finalScore: number | null;
  updatedAt: Date;
}

export interface XapiAssignmentSource {
  orgId: string;
  assignmentId: string;
  assignmentTitle: string;
  maxScore: number;
  courseId?: string | null;
  curriculumCodes: string[];
  entries: XapiGradeEntryInput[];
}

function deidentifiedActorName(orgId: string, studentId: string): string {
  return `anon-${createHash('sha256').update(`${orgId}:${studentId}`).digest('hex').slice(0, 24)}`;
}

function clampScaled(score: number): number {
  return Math.max(-1, Math.min(1, score));
}

/** 依教育部 PADS Profile 產生去識別化 xAPI Statement（預設 1.0.3，相容 2.0.0）。 */
export function buildPadsStatements(
  source: XapiAssignmentSource,
  version: XapiVersion = '1.0.3',
): XapiStatement[] {
  const maxScore = source.maxScore > 0 ? source.maxScore : 1;
  return source.entries.map((entry) => {
    const raw = entry.finalScore ?? 0;
    const scaled = clampScaled(raw / maxScore);
    const statement = {
      id: cryptoRandomUuid(entry.gradeEntryId),
      actor: {
        objectType: 'Agent' as const,
        account: {
          homePage: PADS_ACTOR_HOMEPAGE,
          name: deidentifiedActorName(source.orgId, entry.studentId),
        },
      },
      verb: {
        id: 'https://w3id.org/xapi/adl/verbs/answered',
        display: { 'zh-TW': '完成作業' },
      },
      object: {
        id: `https://comclass.org/activities/assignments/${source.assignmentId}`,
        objectType: 'Activity' as const,
        definition: {
          name: { 'zh-TW': source.assignmentTitle },
          type: 'https://w3id.org/xapi/acrossx/activity-types/assessment',
        },
      },
      result: {
        score: {
          scaled,
          raw,
          min: 0,
          max: source.maxScore,
        },
        success: scaled >= 0.6,
        completion: true,
      },
      context: {
        language: 'zh-TW',
        extensions: {
          [PADS_ALIGNMENT_EXTENSION_KEY]: source.curriculumCodes.map((code) => ({
            id: code,
            type: 'https://w3id.org/xapi/acrossx/activity-types/curriculum',
          })),
        },
      },
      timestamp: entry.updatedAt.toISOString(),
      version,
    };
    return XapiStatementSchema.parse(statement);
  });
}

function cryptoRandomUuid(seed: string): string {
  const hex = createHash('sha256').update(`m9a-pads:${seed}`).digest('hex');
  const variant = ((parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, '0');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(18, 20)}-${hex.slice(20, 32)}`;
}

export function statementsToNdjson(statements: XapiStatement[]): string {
  return `${statements.map((statement) => JSON.stringify(statement)).join('\n')}\n`;
}
