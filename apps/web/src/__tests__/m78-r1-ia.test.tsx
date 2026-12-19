import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { LandingPage } from '../pages/LandingPage.js';
import { StudentDashboardPage } from '../pages/student/StudentDashboardPage.js';
import { TeacherDashboardPage } from '../pages/teacher/TeacherDashboardPage.js';
import { StudentCommunityPage } from '../pages/student/StudentCommunityPage.js';
import { TeacherCommunityPage } from '../pages/teacher/TeacherCommunityPage.js';
import { StudentContentPage } from '../pages/student/StudentContentPage.js';
import { ModuleGate } from '../components/ui/ModuleGate.js';

function authValue(role: UserRole | null): AuthContextValue {
  return {
    user: role
      ? {
          id: `user-${role}`,
          orgId: 'org-1',
          email: `${role}@example.tw`,
          displayName: `${role} 使用者`,
          role,
        }
      : null,
    org: { id: 'org-1', slug: 'example', name: '示範學校', plan: 'free_edu', createdAt: '' },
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

function withAuth(role: UserRole | null, node: ReactNode) {
  return (
    <MemoryRouter>
      <ToastProvider>
        <AuthContext.Provider value={authValue(role)}>{node}</AuthContext.Provider>
      </ToastProvider>
    </MemoryRouter>
  );
}

describe('M7.8-A R1 資訊架構與權限裁切', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('公開首頁提供四個角色入口與唯一主標', () => {
    vi.stubGlobal('fetch', vi.fn(async () => json([])));
    render(withAuth(null, <LandingPage />));

    expect(
      screen.getByRole('heading', { name: 'One World, One Classroom' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '教師登入' })).toHaveAttribute(
      'href',
      '/login?role=teacher',
    );
    expect(screen.getByRole('link', { name: '學生登入' })).toHaveAttribute(
      'href',
      '/login?role=student',
    );
    expect(screen.getByRole('link', { name: '家長登入' })).toHaveAttribute(
      'href',
      '/login?role=parent',
    );
    expect(screen.getByRole('link', { name: '學校行政' })).toHaveAttribute(
      'href',
      '/login?role=school',
    );
    expect(screen.getByRole('form', { name: '免登入進班' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '輸入課堂代碼進班 →' })).toHaveAttribute(
      'href',
      '/join',
    );
  });

  it('學生的立即開課彈窗不得出現制定教課計畫', () => {
    setToken('student-token');
    vi.stubGlobal('fetch', vi.fn(async () => json([])));
    render(withAuth('student', <StudentDashboardPage />));

    fireEvent.click(screen.getByRole('button', { name: '立即開課（翻轉小老師）' }));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('小組教室投影展示')).toBeInTheDocument();
    expect(screen.getByText('發起同學線上討論室')).toBeInTheDocument();
    expect(screen.queryByText(/制定教課計畫/)).not.toBeInTheDocument();
    expect(screen.queryByText(/備課管理/)).not.toBeInTheDocument();
  });

  it('教師的立即開課彈窗保留三個選項', () => {
    setToken('teacher-token');
    vi.stubGlobal('fetch', vi.fn(async () => json([])));
    render(withAuth('teacher', <TeacherDashboardPage />));

    fireEvent.click(screen.getByRole('button', { name: '立即開課（教師主要入口）' }));

    expect(screen.getByText('一般教室（軟體廣播＋LMS）')).toBeInTheDocument();
    expect(screen.getByText('線上教室（多方視訊會議）')).toBeInTheDocument();
    expect(screen.getByText('制定教課計畫・選教案')).toBeInTheDocument();
  });

  it('學生交流社群的 DOM 不得存在教師控制項', () => {
    setToken('student-token');
    vi.stubGlobal('fetch', vi.fn(async () => json([])));
    const { container } = render(withAuth('student', <StudentCommunityPage />));

    expect(container.textContent).not.toContain('通訊錄選員建群');
    expect(container.textContent).not.toContain('群組立即開課');
    expect(container.textContent).not.toContain('發布置頂公告');
    expect(screen.queryByRole('button', { name: '通訊錄選員建群' })).not.toBeInTheDocument();
  });

  it('教師交流社群保留教師控制項', async () => {
    setToken('teacher-token');
    const group = {
      id: 'group-1',
      name: '測試班級交流群',
      kind: 'course',
      courseId: 'course-1',
      sessionId: null,
      mode: 'discussion',
      autoCloseAt: null,
      isClosed: false,
      memberCount: 3,
      myRole: 'teacher',
      unreadCount: 0,
      lastMessage: null,
      pinnedAnnouncement: null,
      prefs: {
        groupId: 'group-1',
        sortOrder: 0,
        stickyNoteText: null,
        stickyNoteColor: null,
        updatedAt: '2026-12-15T08:00:00.000Z',
      },
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.endsWith('/community/groups')) return json({ enabled: true, groups: [group] });
        if (url.endsWith('/community/groups/group-1')) {
          return json({ ...group, pins: [], members: [] });
        }
        if (url.includes('/messages')) return json({ messages: [], hasMore: false });
        if (url.includes('/files')) return json({ files: [], hasMore: false });
        return json([]);
      }),
    );
    render(withAuth('teacher', <TeacherCommunityPage />));

    expect(screen.getByRole('button', { name: '通訊錄選員建群' })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: /^測試班級交流群/ }));
    expect(await screen.findByRole('button', { name: '群組立即開課' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '發布置頂公告' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '公告模式' })).toBeInTheDocument();
  });

  it('學生內容頁不得出現任何教師控制項', async () => {
    setToken('student-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/public/lessons')) {
          return json([
            {
              id: 'lesson-1',
              title: '水的循環',
              subject: '自然',
              gradeBand: '國中',
              contentLicense: 'cc_by',
              forkedFromId: null,
              version: 1,
              updatedAt: '2026-12-01T00:00:00.000Z',
            },
          ]);
        }
        return json([]);
      }),
    );
    render(withAuth('student', <StudentContentPage />));

    expect(screen.getByText('公開學習資源探索')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: '開啟學習包' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '建立教案' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '複製並改編教案' })).not.toBeInTheDocument();
    expect(screen.queryByText('我的教案管理')).not.toBeInTheDocument();
    expect(screen.queryByText('分享與授權')).not.toBeInTheDocument();
  });

  it('ModuleGate 在旗標關閉時不渲染子層', () => {
    const { rerender } = render(
      <ModuleGate flag="portfolioDraft">
        <span>關閉時不應該出現</span>
      </ModuleGate>,
    );
    expect(screen.queryByText('關閉時不應該出現')).not.toBeInTheDocument();

    rerender(
      <ModuleGate flag="aiTutor">
        <span>開啟時應該出現</span>
      </ModuleGate>,
    );
    expect(screen.getByText('開啟時應該出現')).toBeInTheDocument();
  });

  it('Top Bar 顯示身分色標與帳號選單', () => {
    setToken('teacher-token');
    vi.stubGlobal('fetch', vi.fn(async () => json([])));
    render(withAuth('teacher', <TeacherDashboardPage />));

    const capsule = screen.getByRole('button', {
      name: '個人帳號管理與身分切換（目前身分：教師 teacher 使用者）',
    });
    expect(capsule).toBeInTheDocument();
    expect(screen.getAllByText('教師').length).toBeGreaterThan(0);
  });
});
