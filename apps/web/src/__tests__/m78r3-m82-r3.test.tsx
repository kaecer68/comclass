import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { SchedulePageView } from '../components/schedule/SchedulePageView.js';
import { SchoolCalendarPage } from '../pages/school/SchoolCalendarPage.js';
import { ModuleFlagsPanel } from '../components/module-flags/ModuleFlagsPanel.js';

const ALL_FLAGS = {
  remote_video: true,
  recording_makeup: true,
  ai_tutor: true,
  field_capture: true,
  learning_community: true,
  student_group_start: false,
  content_market: true,
  student_open_resources: true,
  portfolio_draft: false,
  parent_digest: false,
  self_assessment_errorlog: false,
  self_directed_plan: true,
  peer_review: false,
  hub_commerce: false,
};

function authValue(role: UserRole): AuthContextValue {
  return {
    user: {
      id: 'adm-1',
      orgId: 'org-1',
      email: 'admin@example.tw',
      displayName: '王主任',
      role,
    },
    org: { id: 'org-1', slug: 'example', name: '示範學校', plan: 'free_edu', createdAt: '' },
    loading: false,
    error: null,
    refresh: async () => {},
    logout: vi.fn(),
  };
}

function withAuth(node: ReactNode) {
  return (
    <MemoryRouter initialEntries={['/school/calendar']}>
      <ToastProvider>
        <AuthContext.Provider value={authValue('org_admin')}>{node}</AuthContext.Provider>
      </ToastProvider>
    </MemoryRouter>
  );
}

function json(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status < 400,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
    blob: async () => new Blob([JSON.stringify(body)]),
  } as unknown as Response);
}

const WEEK_ITEM = {
  id: 'sch-1',
  orgId: 'org-1',
  courseId: 'course-1',
  defaultLessonId: null,
  weekday: 1,
  periodNo: 1,
  startTime: '08:00',
  endTime: '08:40',
  roomLabel: '三年二班',
  sessionType: 'general',
  sessionTypeLabel: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  courseName: '自然課',
  subject: '自然',
  gradeBand: '國中',
  teacherDisplayName: '林老師',
  lessonTitle: null,
  courseColorKey: null,
  courseMemoLabel: null,
};

const CALENDAR_EVENT = {
  id: 'cal-1',
  orgId: 'org-1',
  title: '全校運動會',
  category: 'activity',
  startAt: '2026-12-17T00:00:00.000Z',
  endAt: '2026-12-17T15:59:00.000Z',
  visibility: 'public',
  location: '操場',
};

function installFetch() {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const mock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({
      url,
      method,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    if (url.includes('/schedules/week')) {
      return json({ items: [WEEK_ITEM], prefs: [] });
    }
    if (url.endsWith('/api/v1/courses')) return json([{ id: 'course-1', name: '自然課' }]);
    if (url.includes('/calendar/events')) return json([CALENDAR_EVENT]);
    if (url.includes('/admin/module-flags')) return json({ defaultModuleFlags: ALL_FLAGS });
    return json(null);
  });
  vi.stubGlobal('fetch', mock);
  return calls;
}

/** 模擬 matchMedia：只有 (min-width: 900px) 為 true */
function stubMatchMedia() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('min-width: 900px'),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

describe('M7.8 R3：週課表、校務行事曆與兩層模組開關', () => {
  beforeEach(() => {
    setToken('test-token');
    stubMatchMedia();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('週課表：渲染表格網格、展開晚間節次並可設定個人配色', async () => {
    const calls = installFetch();
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <SchedulePageView role="school" />
      </ToastProvider>,
    );

    const table = await screen.findByRole('table', { name: '每週課表網格' });
    expect(table).toBeInTheDocument();
    expect(within(table).getByText('自然課')).toBeInTheDocument();
    expect(within(table).getByText('第 8 節')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '展開 9–16 節' }));
    expect(screen.getByText('第 16 節')).toBeInTheDocument();

    await user.click(within(table).getByRole('button', { name: /自然課/ }));
    expect(
      await screen.findByText('我的課表個人配色與提醒（僅自己可見）'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: '天空藍色票' }));
    await user.click(screen.getByRole('button', { name: '套用我的課表配色' }));

    await waitFor(() => {
      const put = calls.find((call) => call.method === 'PUT');
      expect(put?.url).toContain('/courses/course-1/visual-prefs');
      expect(put?.body).toMatchObject({ colorKey: 'sky' });
    });
  });

  it('校務行事曆：月檢視顯示活動、清單檢視可切換並新增活動', async () => {
    const calls = installFetch();
    const user = userEvent.setup();
    render(withAuth(<SchoolCalendarPage />));

    expect(await screen.findByText('校務行事曆管理')).toBeInTheDocument();
    expect(screen.getAllByText('全校運動會').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('tab', { name: '清單' }));
    expect((await screen.findAllByText('全校運動會')).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: '新增校務活動' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('活動名稱'), '期末成果發表');
    await user.click(within(dialog).getByRole('button', { name: '新增校務活動' }));

    await waitFor(() => {
      const post = calls.find((call) => call.method === 'POST' && call.url.includes('/calendar/events'));
      expect(post).toBeDefined();
      expect(post?.body).toMatchObject({ title: '期末成果發表' });
    });
  });

  it('模組開關：14 鍵開關，切換會送出 PATCH', async () => {
    const calls = installFetch();
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ModuleFlagsPanel />
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getAllByRole('switch')).toHaveLength(14));
    expect(screen.getByRole('switch', { name: /學習交流社群/ })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /學生發起同班小組討論/ })).toBeInTheDocument();

    await user.click(screen.getByRole('switch', { name: /學習交流社群/ }));

    await waitFor(() => {
      const patch = calls.find((call) => call.method === 'PATCH');
      expect(patch?.url).toContain('/admin/module-flags');
      expect(patch?.body).toMatchObject({ defaultModuleFlags: { learning_community: false } });
    });
  });
});
