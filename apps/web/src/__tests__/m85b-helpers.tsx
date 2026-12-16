import type { ReactNode } from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type {
  ErrorNotebookEntry,
  LearningBlockUploadBinding,
  SelfDirectedLog,
  SelfDirectedMilestone,
  SelfDirectedPlan,
  SelfDirectedPlanRevision,
  TeacherSelfDirectedPlan,
  UserRole,
} from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { ModuleFlagsProvider } from '../components/ui/ModuleGate.js';

export function authValue(role: UserRole): AuthContextValue {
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
    logout: () => {},
  };
}

export function withAuth(role: UserRole, node: ReactNode): void {
  render(
    <MemoryRouter>
      <ToastProvider>
        <ModuleFlagsProvider>
          <AuthContext.Provider value={authValue(role)}>{node}</AuthContext.Provider>
        </ModuleFlagsProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

export function json(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status < 400,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
    blob: async () => new Blob([JSON.stringify(body)]),
  } as unknown as Response);
}

export function flagsResponse(flags: Record<string, boolean>) {
  return json({
    defaultModuleFlags: {},
    courseModuleFlags: null,
    effectiveModuleFlags: flags,
  });
}

export const ALL_LEARNING_FLAGS_ON = {
  self_directed_plan: true,
  self_assessment_errorlog: true,
  ai_tutor: true,
  portfolio_draft: true,
  parent_digest: true,
};

export function makeMilestones(): SelfDirectedMilestone[] {
  return [
    { title: '環境安裝與基礎語法', weeks: '第 1–3 週', hours: 4, description: '裝好工具並跑出第一個小程式。' },
    { title: '需求拆解與資料結構', weeks: '第 4–8 週', hours: 5, description: '把想法拆成可執行步驟。' },
    { title: '核心功能完成與測試', weeks: '第 9–14 週', hours: 6, description: '完成主要功能並驗證。' },
    { title: '整理作品與公開說明', weeks: '第 15–18 週', hours: 3, description: '整理成果與說明。' },
  ];
}

export function makeLog(overrides: Partial<SelfDirectedLog> = {}): SelfDirectedLog {
  return {
    id: 'log-1',
    planId: 'plan-1',
    weekNo: 3,
    hoursSpent: 2,
    moodStatus: 'smooth',
    summary: '完成基本語法練習與第一個小程式。',
    scanStatus: 'none',
    mimeType: null,
    fileSizeBytes: null,
    exifStripped: false,
    scannedAt: null,
    teacherAcknowledgedAt: null,
    hasPhoto: false,
    photoReady: false,
    createdAt: '2026-12-10T02:00:00.000Z',
    ...overrides,
  };
}

export function makeRevision(
  overrides: Partial<SelfDirectedPlanRevision> = {},
): SelfDirectedPlanRevision {
  return {
    id: 'rev-1',
    planId: 'plan-1',
    actorId: 'user-student',
    actorName: '林佳穎',
    revisionType: 'student_revision',
    reason: '調整第二階段難度',
    snapshotBefore: {
      title: '原計畫',
      motivation: '原動機',
      targetHours: 18,
      milestones: makeMilestones(),
    },
    snapshotAfter: {
      title: '新計畫',
      motivation: '原動機',
      targetHours: 18,
      milestones: makeMilestones(),
    },
    createdAt: '2026-12-11T02:00:00.000Z',
    ...overrides,
  };
}

export function makePlan(overrides: Partial<SelfDirectedPlan> = {}): SelfDirectedPlan {
  return {
    id: 'plan-1',
    studentId: 'user-student',
    courseId: 'course-1',
    courseName: '高一甲',
    advisorTeacherId: 'user-teacher',
    advisorTeacherName: '林志明',
    academicTerm: '114 學年度第 1 學期',
    category: 'coding',
    title: '做一個解決生活問題的小工具',
    motivation: '想用程式解決自己在意的生活問題。',
    targetHours: 18,
    milestones: makeMilestones(),
    status: 'active',
    approvedAt: '2026-12-01T02:00:00.000Z',
    approvedBy: 'user-teacher',
    createdAt: '2026-11-20T02:00:00.000Z',
    updatedAt: '2026-12-10T02:00:00.000Z',
    totalHours: 4,
    logs: [makeLog()],
    revisions: [],
    exports: [],
    ...overrides,
  };
}

export function makeTeacherPlan(
  overrides: Partial<TeacherSelfDirectedPlan> = {},
): TeacherSelfDirectedPlan {
  const base = makePlan({
    studentId: overrides.studentId ?? 'stu-1',
    ...overrides,
  });
  return {
    ...base,
    studentName: '林佳穎',
    latestLogAt: '2026-12-10T02:00:00.000Z',
    latestLogSummary: '完成基本語法練習與第一個小程式。',
    latestMood: 'smooth',
    revisionCount: 0,
    guidanceCount: 0,
    ...overrides,
  };
}

export function makeEntry(overrides: Partial<ErrorNotebookEntry> = {}): ErrorNotebookEntry {
  return {
    id: 'entry-1',
    courseId: 'course-1',
    sourceType: 'photo',
    sourceQuestionId: null,
    subject: '數學',
    unitName: '多項式與三角比',
    title: '餘式定理求二次多項式餘式',
    questionText: '',
    causes: ['觀念模糊', '計算粗心'],
    solutionNote: '先把 x=1 代入求餘數，再用因式定理檢查。',
    masteredCount: 1,
    lastReviewedAt: null,
    nextReviewAt: null,
    scanStatus: 'none',
    mimeType: null,
    fileSizeBytes: null,
    exifStripped: false,
    scannedAt: null,
    rotationDeg: 0,
    hasPhoto: false,
    photoReady: false,
    createdAt: '2026-12-10T02:00:00.000Z',
    updatedAt: '2026-12-10T02:00:00.000Z',
    ...overrides,
  };
}

export const SAMPLE_BINDING: LearningBlockUploadBinding = {
  uploadId: '01940000-0000-7000-8000-0000000000a1',
  originalKey: 'quarantine/learning-blocks/org-1/self-directed/01940000-0000-7000-8000-0000000000a1',
  fileName: '實作照片.jpg',
  mimeType: 'image/jpeg',
  fileSizeBytes: 1024,
};

export function pickFile(name = '實作照片.jpg', type = 'image/jpeg') {
  return new File(['test'], name, { type });
}
