import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { StudentCoursesPage } from '../pages/student/StudentCoursesPage.js';
import { StudentDashboardPage } from '../pages/student/StudentDashboardPage.js';
import { StudentPreClassPage } from '../pages/student/StudentPreClassPage.js';
import { ParentDashboardPage } from '../pages/parent/ParentDashboardPage.js';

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

describe('student and parent portals', () => {
  it('lets a student enrol with a class code', async () => {
    setToken('student-token');
    let enrolled = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/courses/enroll-by-code')) {
          enrolled = true;
          return json({ courseId: course.id, role: 'student', memberCount: 1 });
        }
        if (url.includes('/courses')) return json(enrolled ? [course] : []);
        return json({});
      }),
    );

    render(withAuth('student', <StudentCoursesPage />));
    fireEvent.change(screen.getByLabelText('班級加入碼'), { target: { value: 'abc123' } });
    fireEvent.click(screen.getByRole('button', { name: '加入班級' }));

    await waitFor(() => expect(screen.getByText('已加入班級')).toBeInTheDocument());
    expect(await screen.findByText('一年甲班')).toBeInTheDocument();
    expect(enrolled).toBe(true);
  });

  it('puts the live class first for a student and gives one clear action', async () => {
    setToken('student-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/me/makeup')) return json({ assignments: [] });
        if (url.includes('/sessions')) return json([session]);
        if (url.includes('/courses')) return json([course]);
        return json({});
      }),
    );

    render(withAuth('student', <StudentDashboardPage />));

    expect(await screen.findByText('現在進行中')).toBeInTheDocument();
    expect(screen.getAllByText('密度與浮力').length).toBeGreaterThan(0);
    expect(screen.getByText('學生工作台')).toBeInTheDocument();
    // 學生視角：光暈在「進入課堂」，「立即開課」保留翻轉小老師入口
    expect(
      screen.getByRole('button', { name: '進入課堂（已修課直接進班）' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '立即開課（翻轉小老師）' }),
    ).toBeInTheDocument();
    expect(screen.getByText('今日課程')).toBeInTheDocument();
  });

  it('shows only approved parent child summaries', async () => {
    setToken('parent-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/parent/overview')) {
          return json({
            children: [
              {
                studentUserId: 'student-1',
                displayName: '王小明',
                courses: [course],
                recentSessions: [session],
              },
            ],
          });
        }
        return json({});
      }),
    );

    render(withAuth('parent', <ParentDashboardPage />));

    expect(await screen.findByText('王小明')).toBeInTheDocument();
    expect(screen.getByText(/一年甲班/)).toBeInTheDocument();
    expect(screen.getAllByText(/密度與浮力/).length).toBeGreaterThan(0);
  });

  it('enters a pre-class session and stores the student ws token', async () => {
    setToken('student-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/sessions/session-1/enter')) {
          return json({ sessionId: 'session-1', participantId: 'p1', wsToken: 'ws-student-token' });
        }
        if (url.includes('/sessions')) {
          return json([session]);
        }
        return json({});
      }),
    );

    render(
      <MemoryRouter initialEntries={['/student/pre-class']}>
        <ToastProvider>
          <AuthContext.Provider value={authValue('student')}>
            <Routes>
              <Route path="/student/pre-class" element={<StudentPreClassPage />} />
              <Route path="/sessions/:id/student" element={<span>student classroom</span>} />
            </Routes>
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('button', { name: '進入預習' }));
    expect(await screen.findByText('student classroom')).toBeInTheDocument();
    expect(sessionStorage.getItem('comclass.student.session-1')).toContain('ws-student-token');
  });

  it('shows the parent link request form while no child is approved', async () => {
    setToken('parent-token');
    vi.stubGlobal('fetch', vi.fn(async () => json({ children: [] })));

    render(withAuth('parent', <ParentDashboardPage />));

    expect(
      await screen.findByText('尚無已核准之親子綁定，請聯繫學校管理員核准'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('孩子電子郵件')).toBeInTheDocument();
  });

});
