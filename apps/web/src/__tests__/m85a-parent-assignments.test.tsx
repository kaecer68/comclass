import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { ParentAssignmentsResponse, RubricLevelKey, UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { FORBIDDEN_UI_TERMS } from '../lib/assignment-labels.js';
import { ParentReportsPage } from '../pages/parent/ParentReportsPage.js';

function authValue(role: UserRole): AuthContextValue {
  return {
    user: {
      id: `user-${role}`,
      orgId: 'org-1',
      email: `${role}@example.tw`,
      displayName: `${role} 使用者`,
      role,
    },
    org: null,
    loading: false,
    error: null,
    refresh: async () => {},
    logout: vi.fn(),
  };
}

function json(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status < 400,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response);
}

function withAuth(role: UserRole, node: ReactNode) {
  return (
    <MemoryRouter>
      <ToastProvider>
        <AuthContext.Provider value={authValue(role)}>{node}</AuthContext.Provider>
      </ToastProvider>
    </MemoryRouter>
  );
}

const LEVELS: Array<{ key: RubricLevelKey; label: string; score: number; description: string }> = [
  { key: 'excellent', label: '優良', score: 4, description: '能完整說明核心概念。' },
  { key: 'proficient', label: '精熟', score: 3, description: '能正確說明核心概念。' },
  { key: 'basic', label: '基礎', score: 2, description: '能大致說明核心概念。' },
  { key: 'needs_improvement', label: '待加強', score: 1, description: '核心概念理解不足。' },
];

const rubricSnapshot = {
  showScoreToStudents: true,
  criteria: [
    {
      id: 'criterion-understanding',
      title: '理解與探究',
      levels: LEVELS.map((level) => ({ ...level })),
    },
    {
      id: 'criterion-application',
      title: '實作與表達',
      levels: LEVELS.map((level) => ({ ...level })),
    },
  ],
};

const publishedItem: ParentAssignmentsResponse['items'][number] = {
  distributionId: 'dist-1',
  assignmentId: 'asg-1',
  courseId: 'course-1',
  courseName: '高一自然',
  title: '牛頓第二運動定律實驗報告',
  dueAt: '2026-12-10T02:00:00.000Z',
  gradesPublishedAt: '2026-12-12T02:00:00.000Z',
  published: true,
  submissionStatus: 'submitted',
  finalScore: 27,
  teacherComment: '觀察紀錄完整，能連結課本題目做延伸提問。',
  rubricSelections: {
    'criterion-understanding': { levelKey: 'proficient', score: 3 },
    'criterion-application': { levelKey: 'proficient', score: 3 },
  },
  showRubricToStudents: true,
  rubricSnapshot,
};

/** 未發布項目：後端正常情況會回 null，這裡刻意帶著分數與評語，驗證前端只顯示已發布資料。 */
const draftItem: ParentAssignmentsResponse['items'][number] = {
  distributionId: 'dist-2',
  assignmentId: 'asg-2',
  courseId: 'course-1',
  courseName: '高一自然',
  title: '水循環與極端降雨閱讀筆記',
  dueAt: '2026-12-18T02:00:00.000Z',
  gradesPublishedAt: null,
  published: false,
  submissionStatus: 'submitted',
  finalScore: 27,
  teacherComment: '尚未發布的草稿評語不該出現在家長畫面。',
  showRubricToStudents: true,
  rubricSnapshot,
};

const missingItem: ParentAssignmentsResponse['items'][number] = {
  distributionId: 'dist-3',
  assignmentId: 'asg-3',
  courseId: 'course-1',
  courseName: '高一自然',
  title: '生態系能量流動海報',
  dueAt: '2026-12-20T02:00:00.000Z',
  gradesPublishedAt: null,
  published: false,
  submissionStatus: 'missing',
  finalScore: null,
  teacherComment: null,
  showRubricToStudents: true,
  rubricSnapshot: null,
};

function createServer(options: {
  parentDigest?: boolean;
  items?: ParentAssignmentsResponse['items'];
}) {
  const parentDigest = options.parentDigest ?? true;
  const items = options.items ?? [publishedItem, draftItem];
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: unknown) => {
    const url = String(input);
    const parsed = new URL(url, 'http://localhost');
    const path = parsed.pathname;
    calls.push(`${path}${parsed.search}`);
    if (path === '/api/v1/me/module-flags') {
      return json({
        defaultModuleFlags: {},
        courseModuleFlags: null,
        effectiveModuleFlags: { parent_digest: parentDigest },
      });
    }
    if (path === '/api/v1/parent/overview') {
      return json({
        children: [
          {
            studentUserId: 'stu-1',
            displayName: '王小明',
            courses: [],
            recentSessions: [],
          },
        ],
      });
    }
    if (path === '/api/v1/parent/reports') {
      return json({ enabled: parentDigest, items: [] });
    }
    if (path === '/api/v1/parent/children/stu-1/assignments') {
      return json({ studentId: 'stu-1', studentName: '王小明', items });
    }
    return json({ error: { code: 'NOT_FOUND', message: `unexpected ${path}`, requestId: 'r' } }, 404);
  });
  return { fetchMock, calls };
}

/** 家長端不得出現的教師端控制項字樣。 */
const TEACHER_CONTROL_TERMS = [
  '退回訂正',
  '催繳',
  '排除此筆',
  '修改分數',
  'AI 初評',
  '草稿未曝光',
  '匯出',
  '下載',
  '提醒老師',
  '班級排名',
  '班級平均',
];

describe('M8.5-A 家長端孩子作業與評量進度', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('已發布的作業顯示等第、分數與老師評語，未發布項目只顯示繳交狀態', async () => {
    setToken('parent-token');
    const server = createServer({});
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('parent', <ParentReportsPage />));

    expect(await screen.findByText('孩子作業與評量進度')).toBeInTheDocument();
    expect(screen.getByText('已核准親子綁定 ✓')).toBeInTheDocument();
    expect(await screen.findByText('牛頓第二運動定律實驗報告')).toBeInTheDocument();
    expect(screen.getByText('精熟')).toBeInTheDocument();
    expect(screen.queryByText('優良')).not.toBeInTheDocument();
    expect(screen.getByText('27 / 30')).toBeInTheDocument();
    expect(
      screen.getByText('老師評語：觀察紀錄完整，能連結課本題目做延伸提問。'),
    ).toBeInTheDocument();
    expect(screen.getByText('已發布回饋')).toBeInTheDocument();

    // 未發布項目：只顯示繳交狀態，不得出現分數、評語或等第。
    expect(screen.getByText('水循環與極端降雨閱讀筆記')).toBeInTheDocument();
    expect(screen.getAllByText('27 / 30')).toHaveLength(1);
    expect(screen.queryByText(/尚未發布的草稿評語/)).not.toBeInTheDocument();
    expect(screen.getByText('已收件 ✓')).toBeInTheDocument();
  });

  it('未發布的作業只顯示繳交狀態（準時繳交／遲交／尚未繳交／待訂正），不出現分數與評語', async () => {
    setToken('parent-token');
    const server = createServer({
      items: [
        draftItem,
        { ...missingItem, distributionId: 'dist-4', submissionStatus: 'late' },
        missingItem,
        { ...missingItem, distributionId: 'dist-5', submissionStatus: 'returned' },
      ],
    });
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('parent', <ParentReportsPage />));

    expect(await screen.findByText('孩子作業與評量進度')).toBeInTheDocument();
    expect(await screen.findByText('繳交狀態：準時繳交')).toBeInTheDocument();
    expect(screen.getByText('繳交狀態：遲交')).toBeInTheDocument();
    expect(screen.getByText('繳交狀態：尚未繳交')).toBeInTheDocument();
    expect(screen.getByText('繳交狀態：待訂正')).toBeInTheDocument();
    expect(screen.getAllByText('已收件 ✓')).toHaveLength(2);
    expect(screen.getByText('尚未繳交')).toBeInTheDocument();
    expect(screen.getByText('待訂正')).toBeInTheDocument();
    expect(screen.queryByText('27 / 30')).not.toBeInTheDocument();
    expect(screen.queryByText('優良')).not.toBeInTheDocument();
    expect(screen.queryByText(/尚未發布的草稿評語/)).not.toBeInTheDocument();
  });

  it('家長報告模組關閉時整個作業進度區塊不存在，也不發出作業查詢', async () => {
    setToken('parent-token');
    const server = createServer({ parentDigest: false });
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('parent', <ParentReportsPage />));

    expect(await screen.findByText('家長報告尚未開啟')).toBeInTheDocument();
    await waitFor(() =>
      expect(server.calls.some((call) => call.startsWith('/api/v1/me/module-flags'))).toBe(true),
    );
    expect(
      server.calls.some((call) => call.startsWith('/api/v1/parent/children/stu-1/assignments')),
    ).toBe(false);
    expect(screen.queryByText('孩子作業與評量進度')).not.toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toContain('孩子作業與評量進度');
    expect(screen.queryByText('已隱藏')).not.toBeInTheDocument();
  });

  it('畫面不得出現禁用工程字眼與教師端控制項', async () => {
    setToken('parent-token');
    const server = createServer({});
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('parent', <ParentReportsPage />));

    expect(await screen.findByText('孩子作業與評量進度')).toBeInTheDocument();
    expect(await screen.findByText('牛頓第二運動定律實驗報告')).toBeInTheDocument();
    const text = document.body.textContent ?? '';
    for (const term of FORBIDDEN_UI_TERMS) {
      expect(text, `家長畫面不得出現禁用字眼「${term}」`).not.toContain(term);
    }
    for (const term of TEACHER_CONTROL_TERMS) {
      expect(text, `家長畫面不得出現教師端控制項「${term}」`).not.toContain(term);
    }
    expect(text).not.toContain('評分規準');
    expect(text).not.toContain('已隱藏');
  });
});
