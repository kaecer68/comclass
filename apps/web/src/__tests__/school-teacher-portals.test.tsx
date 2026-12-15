import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { TeacherDashboardPage } from '../pages/teacher/TeacherDashboardPage.js';
import { SchoolDashboardPage } from '../pages/school/SchoolDashboardPage.js';
import { SchoolCoursesPage } from '../pages/school/SchoolCoursesPage.js';
import { TeacherLessonsPage } from '../pages/teacher/TeacherLessonsPage.js';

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

const course = {
  id: 'course-1',
  name: '一年甲班',
  subject: '自然',
  gradeBand: '國中',
  academicTerm: '115上',
  memberCount: 24,
  enrollCode: 'ABC123',
};

const session = {
  id: 'session-1',
  lessonTitle: '密度與浮力',
  courseName: '一年甲班',
  status: 'live',
};

describe('role portal pages', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('shows a teacher dashboard with the symmetric entry cards and the live class', async () => {
    setToken('teacher-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/courses')) return json([course]);
        if (url.includes('/sessions')) return json([session]);
        return json({});
      }),
    );

    render(withAuth('teacher', <TeacherDashboardPage />));

    // R1 身分眉標（E2E 錨點）
    expect(await screen.findByText('教師工作台')).toBeInTheDocument();
    // 對稱雙卡：立即開課（當前身分光暈）與進入課堂
    expect(
      screen.getByRole('button', { name: '立即開課（教師主要入口）' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '進入課堂（已修課直接進班）' }),
    ).toBeInTheDocument();
    expect(screen.getByText('教師推薦')).toBeInTheDocument();
    // 進行中的課堂仍可從首頁直接進入教室（既有功能不退化）
    expect(await screen.findByText('一年甲班')).toBeInTheDocument();
    expect(screen.getAllByText('密度與浮力').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: '進入教室' })).toBeInTheDocument();
  });

  it('shows school overview counts for an org admin', async () => {
    setToken('admin-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/admin/overview')) {
          return json({
            org: { id: 'org-1', slug: 'example', name: '示範學校', plan: 'free_edu' },
            users: [
              { id: 'u1', displayName: '林老師', email: 'teacher@example.tw', role: 'teacher' },
              { id: 'u2', displayName: '王同學', email: 'student@example.tw', role: 'student' },
            ],
            lessonCounts: { platform: 1, organization: 1, community: 0, personal: 0 },
            recentSessions: [],
          });
        }
        if (url.includes('/courses')) return json([course]);
        if (url.includes('/sessions')) return json([session]);
        return json({});
      }),
    );

    render(withAuth('org_admin', <SchoolDashboardPage />));

    expect(await screen.findByText('示範學校')).toBeInTheDocument();
    expect(screen.getByText('機構人員')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('creates a class and shows the six-character enrol code', async () => {
    setToken('admin-token');
    let created = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/courses') && !created) return json([]);
        if (url.includes('/courses')) return json([course]);
        return json({});
      }),
    );

    render(withAuth('org_admin', <SchoolCoursesPage />));
    fireEvent.change(screen.getByLabelText('班級名稱'), { target: { value: '一年甲班' } });
    created = true;
    fireEvent.click(screen.getByRole('button', { name: '建立班級' }));

    await waitFor(() => expect(screen.getByText('班級已建立')).toBeInTheDocument());
    expect(await screen.findByText(/ABC123/)).toBeInTheDocument();
  });

  it('lists lessons and duplicates one from the teacher library', async () => {
    setToken('teacher-token');
    let duplicateCalled = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/duplicate')) {
          duplicateCalled = true;
          return json({});
        }
        if (url.includes('/lessons/public')) return json([]);
        if (url.includes('/lessons')) {
          return json([
            {
              id: 'lesson-1',
              title: '密度與浮力',
              subject: '自然',
              gradeBand: '國中',
              version: 1,
            },
          ]);
        }
        return json({});
      }),
    );

    render(withAuth('teacher', <TeacherLessonsPage />));
    expect(await screen.findByText('密度與浮力')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '複製' }));

    await waitFor(() => expect(duplicateCalled).toBe(true));
  });

});
