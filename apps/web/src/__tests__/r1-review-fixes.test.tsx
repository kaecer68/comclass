import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import { ToastProvider } from '@comclass/ui';
import type { UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { Card } from '../components/ui/Card.js';
import { CodeInput } from '../components/ui/CodeInput.js';
import { RoleShell } from '../components/RoleShell.js';
import { LandingPage } from '../pages/LandingPage.js';
import { TeacherDashboardPage } from '../pages/teacher/TeacherDashboardPage.js';
import { StudentDashboardPage } from '../pages/student/StudentDashboardPage.js';
import { StudentContentPage } from '../pages/student/StudentContentPage.js';
import { TeacherLessonsPage } from '../pages/teacher/TeacherLessonsPage.js';
import { SchoolCalendarCard } from '../components/home/SchoolCalendarCard.js';
import { LoginPage } from '../pages/LoginPage.js';

/**
 * R1 複審修正的回歸測試：
 * - P0-2 公開櫥窗卡片頂條對比度與 flush
 * - P0-3 org_admin／super_admin 進入 /teacher* 使用教師外殼
 * - P1-1 今日課表「進入課堂」接線
 * - P1-2 Icon Rail／Tab Bar 子頁亮燈
 * - P1-3 CodeInput 退格
 * - P1-4 外殼留白與課表牆色系
 * - P1-5 未登入首頁體驗收斂
 */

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

function withAuth(role: UserRole | null, node: ReactNode, initialEntries = ['/']) {
  return (
    <MemoryRouter initialEntries={initialEntries}>
      <ToastProvider>
        <AuthContext.Provider value={authValue(role)}>{node}</AuthContext.Provider>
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
  } as unknown as Response);
}

/** Icon Rail 與 Tab Bar 都用「主要導覽」標籤，取第一個（Icon Rail） */
function primaryNav(): HTMLElement {
  const navs = screen.getAllByRole('navigation', { name: '主要導覽' });
  const first = navs[0];
  if (!first) throw new Error('找不到主要導覽');
  return first;
}

/** 取第 n 個輸入格（noUncheckedIndexedAccess 下需明確檢查） */
function cellAt(cells: HTMLElement[], index: number): HTMLElement {
  const cell = cells[index];
  if (!cell) throw new Error(`找不到第 ${index + 1} 格`);
  return cell;
}

const TODAY_SCHEDULE = {
  date: '2026-12-14',
  weekday: 1,
  items: [
    {
      id: 'schedule-1',
      orgId: 'org-1',
      courseId: 'course-1',
      defaultLessonId: null,
      weekday: 1,
      periodNo: 1,
      startTime: '08:00',
      endTime: '08:45',
      roomLabel: '教室 A',
      createdAt: '',
      updatedAt: '',
      courseName: '自然課',
      subject: '自然',
      lessonTitle: '水的循環',
      sessionId: 'session-1',
      status: 'live',
      activeSessionId: 'session-1',
    },
  ],
};

describe('R1 複審修正：公開櫥窗與教師外殼', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
    cleanup();
  });

  describe('P0-2 Card flush 與頂條對比', () => {
    it('flush 卡片不帶內建內距', () => {
      const { rerender } = render(<Card data-testid="card">內容</Card>);
      expect(screen.getByTestId('card').className).toContain('p-4');
      expect(screen.getByTestId('card').className).toContain('md:p-5');

      rerender(
        <Card data-testid="card" flush>
          內容
        </Card>,
      );
      const className = screen.getByTestId('card').className;
      expect(className).not.toContain('p-4');
      expect(className).not.toContain('md:p-5');
      expect(className).toContain('rounded-card');
    });

    it('公開即時課卡頂條使用淺色色帶與深色文字，不再是深墨黑底', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: unknown) => {
          const url = String(input);
          if (url.includes('/public/live-sessions')) {
            return json([
              {
                sessionId: 'session-1',
                lessonTitle: '水的循環',
                teacherDisplayName: '林老師',
                subject: '自然',
                gradeBand: '國中',
                auditRequired: false,
              },
            ]);
          }
          return json([]);
        }),
      );
      const { container } = render(withAuth(null, <LandingPage />));

      // 公開即時課卡（overflow-hidden 的 Card）內的頂條
      const card = await waitFor(() => {
        const found = Array.from(container.querySelectorAll('.overflow-hidden')).find((el) =>
          el.querySelector('.bg-role-student-soft'),
        );
        expect(found).toBeDefined();
        return found as HTMLElement;
      });
      const band = card.querySelector('.bg-role-student-soft') as HTMLElement;
      expect(band).not.toBeNull();
      expect(band.className).not.toContain('bg-text-primary');
      expect(band.className).not.toContain('cover-band-shade');
      expect(within(band).getByText('自然').className).toContain('text-role-student-strong');
      // 狀態膠囊在淺色帶上改用白底（surface="elevated"），不是疊加兩個底色 class
      const pill = within(band).getByText('公開直入');
      expect(pill.className).toContain('bg-surface-elevated');
      expect(pill.className).not.toContain('bg-accent-live-soft');
    });

    it('公開學習資源卡頂條也是淺色色帶，不是深墨黑底', async () => {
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
      const { container } = render(withAuth('student', <StudentContentPage />));

      // 公開學習資源卡（overflow-hidden 的 Card）內的頂條
      const card = await waitFor(() => {
        const found = container.querySelector('.overflow-hidden');
        expect(found).not.toBeNull();
        return found as HTMLElement;
      });
      const band = card.querySelector('.bg-role-student-soft') as HTMLElement;
      expect(band).not.toBeNull();
      expect(band.className).not.toContain('bg-text-primary');
      expect(band.className).not.toContain('cover-band-shade');
      // 年級膠囊改用白底（surface="elevated"），不是疊加兩個底色 class
      const chip = within(band).getByText('國中');
      expect(chip.className).toContain('bg-surface-elevated');
      expect(chip.className).not.toContain('bg-surface-panel');
    });

    it('教案市集卡頂條使用教師淺綠色帶與白底年級 Chip，且不再重複渲染分頁列', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: unknown) => {
          const url = String(input);
          if (url.includes('/lessons/public')) {
            return json([
              {
                id: 'pub-lesson-1',
                title: '校園微氣候觀測',
                subject: '地球科學',
                gradeBand: '高中',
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
      setToken('teacher-token');
      const { container } = render(
        withAuth(
          'teacher',
          <Routes>
            <Route path="/teacher/lessons" element={<TeacherLessonsPage />} />
          </Routes>,
          ['/teacher/lessons?tab=market'],
        ),
      );

      const card = await waitFor(() => {
        const found = container.querySelector('.overflow-hidden');
        expect(found).not.toBeNull();
        return found as HTMLElement;
      });
      const band = card.querySelector('.bg-role-teacher-soft') as HTMLElement;
      expect(band).not.toBeNull();
      expect(band.className).not.toContain('bg-text-primary');
      expect(band.className).not.toContain('cover-band-shade');
      expect(within(band).getByText('地球科學').className).toContain('text-role-teacher-strong');
      const chip = within(band).getByText('高中');
      expect(chip.className).toContain('bg-surface-elevated');
      expect(chip.className).not.toContain('bg-surface-panel');

      // 分頁導覽統一由 SpaceChips 提供，頁面內不再重複 tablist 或懸空 aria-labelledby
      expect(screen.queryByRole('tablist', { name: '教案分頁' })).not.toBeInTheDocument();
      expect(document.querySelector('[aria-labelledby^="lessons-tab-"]')).toBeNull();
      expect(screen.getByRole('link', { name: '校內共備教案' })).toHaveAttribute(
        'aria-current',
        'page',
      );
    });

    it('學校行事曆分類顯示繁體中文，未列分類原樣回退', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          json([
            {
              id: '01940000-0000-7000-8000-0000000000e1',
              title: '期中考',
              category: 'exam',
              startAt: '2026-12-20T01:00:00.000Z',
              endAt: '2026-12-20T03:00:00.000Z',
              visibility: 'public',
              location: null,
              orgName: '示範學校',
            },
            {
              id: '01940000-0000-7000-8000-0000000000e2',
              title: '教學卓越計畫',
              category: 'meeting',
              startAt: '2026-12-21T01:00:00.000Z',
              endAt: '2026-12-21T02:00:00.000Z',
              visibility: 'public',
              location: '會議室',
              orgName: '示範學校',
            },
            {
              id: '01940000-0000-7000-8000-0000000000e3',
              title: '自定義活動',
              category: 'custom_day',
              startAt: '2026-12-22T01:00:00.000Z',
              endAt: '2026-12-22T02:00:00.000Z',
              visibility: 'public',
              location: null,
              orgName: '示範學校',
            },
          ]),
        ),
      );
      render(<SchoolCalendarCard />);

      expect(await screen.findByText('定期評量')).toBeInTheDocument();
      expect(screen.getByText('校務會議')).toBeInTheDocument();
      expect(screen.getByText('custom_day')).toBeInTheDocument();
      expect(screen.queryByText('exam')).not.toBeInTheDocument();
      expect(screen.queryByText('meeting')).not.toBeInTheDocument();
    });
  });

  describe('P0-3 行政角色進入教師工作台', () => {
    it('org_admin 在 /teacher 使用教師外殼（Icon Rail + Tab Bar），不是行政側邊欄', () => {
      render(
        withAuth(
          'org_admin',
          <RoleShell>
            <span>教師工作台</span>
          </RoleShell>,
          ['/teacher'],
        ),
      );

      expect(screen.getByText('教師工作台')).toBeInTheDocument();
      expect(screen.getAllByRole('navigation', { name: '主要導覽' }).length).toBeGreaterThan(0);
      expect(screen.queryByRole('complementary', { name: '側邊導覽' })).not.toBeInTheDocument();
      expect(within(primaryNav()).getByRole('link', { name: '班級管理' })).toBeInTheDocument();
    });

    it('org_admin 在 /school 仍使用行政側邊欄', () => {
      render(
        withAuth(
          'org_admin',
          <RoleShell>
            <span>學校工作台</span>
          </RoleShell>,
          ['/school'],
        ),
      );

      expect(screen.getByText('學校工作台')).toBeInTheDocument();
      expect(screen.getByRole('complementary', { name: '側邊導覽' })).toBeInTheDocument();
      expect(screen.queryByRole('navigation', { name: '主要導覽' })).not.toBeInTheDocument();
    });

    it('教師身分在 /teacher 一樣使用教師外殼', () => {
      render(
        withAuth(
          'teacher',
          <RoleShell>
            <span>教師工作台</span>
          </RoleShell>,
          ['/teacher'],
        ),
      );

      expect(screen.getAllByRole('navigation', { name: '主要導覽' }).length).toBeGreaterThan(0);
      expect(screen.queryByRole('complementary', { name: '側邊導覽' })).not.toBeInTheDocument();
    });
  });

  describe('P1-2 Icon Rail／Tab Bar 子頁亮燈', () => {
    it('教師在 /teacher/sessions 亮在「班級管理」，首頁不亮', () => {
      render(
        withAuth(
          'teacher',
          <RoleShell>
            <span>課堂管理</span>
          </RoleShell>,
          ['/teacher/sessions'],
        ),
      );

      const rail = primaryNav();
      expect(within(rail).getByRole('link', { name: '班級管理' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      expect(within(rail).getByRole('link', { name: '首頁' })).not.toHaveAttribute('aria-current');
    });

    it('教師在 /teacher/impact 亮在「內容生態」', () => {
      render(
        withAuth(
          'teacher',
          <RoleShell>
            <span>影響力證明</span>
          </RoleShell>,
          ['/teacher/impact'],
        ),
      );

      expect(within(primaryNav()).getByRole('link', { name: '內容生態' })).toHaveAttribute(
        'aria-current',
        'page',
      );
    });

    it('學生在 /student/pre-class 亮在「我的學習」', () => {
      render(
        withAuth(
          'student',
          <RoleShell>
            <span>課前預習</span>
          </RoleShell>,
          ['/student/pre-class'],
        ),
      );

      expect(within(primaryNav()).getByRole('link', { name: '我的學習' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      expect(within(primaryNav()).getByRole('link', { name: '首頁' })).not.toHaveAttribute(
        'aria-current',
      );
    });

    it('學生在 /student 首頁亮在「首頁」', () => {
      render(
        withAuth(
          'student',
          <RoleShell>
            <span>學生工作台</span>
          </RoleShell>,
          ['/student'],
        ),
      );

      expect(within(primaryNav()).getByRole('link', { name: '首頁' })).toHaveAttribute(
        'aria-current',
        'page',
      );
    });
  });

  describe('P1-3 CodeInput 退格', () => {
    it('在空白格按退格會退回前一格並清除前一格數字', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      render(<CodeInput value="12" onChange={onChange} />);

      const cells = screen.getAllByRole('textbox');
      await user.click(cellAt(cells, 2));
      await user.keyboard('{Backspace}');

      expect(onChange).toHaveBeenCalledWith('1');
      expect(cells[1]).toHaveFocus();
    });

    it('在有數字的格子按退格會清除該格數字', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      render(<CodeInput value="12" onChange={onChange} />);

      const cells = screen.getAllByRole('textbox');
      await user.click(cellAt(cells, 1));
      await user.keyboard('{Backspace}');

      expect(onChange).toHaveBeenCalledWith('1');
    });
  });

  describe('P1-4 外殼留白與課表牆色系', () => {
    it('AppShell 在 md 以上留出與 Icon Rail 的間距', () => {
      const { container } = render(
        withAuth(
          'teacher',
          <RoleShell>
            <span>教師工作台</span>
          </RoleShell>,
          ['/teacher'],
        ),
      );
      const layout = container.querySelector('main#main-content')?.parentElement as HTMLElement;
      expect(layout.className).toContain('md:gap-6');
      expect(layout.className).toContain('gap-0');
    });

    it('學生課表牆的分頁選中態用天空藍', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => json([])));
      const { container } = render(withAuth('student', <StudentDashboardPage />));

      await waitFor(() => {
        expect(container.querySelector('button[role="tab"]')).not.toBeNull();
      });
      const selected = container.querySelector(
        'button[role="tab"][aria-selected="true"]',
      ) as HTMLElement;
      expect(selected.className).toContain('text-role-student-strong');
    });

    it('教師課表牆的分頁選中態用翡翠綠', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => json([])));
      const { container } = render(withAuth('teacher', <TeacherDashboardPage />));

      await waitFor(() => {
        expect(container.querySelector('button[role="tab"]')).not.toBeNull();
      });
      const selected = container.querySelector(
        'button[role="tab"][aria-selected="true"]',
      ) as HTMLElement;
      expect(selected.className).toContain('text-role-teacher-strong');
    });
  });

  describe('P1-5 未登入首頁體驗收斂', () => {
    it('首頁以一列文字連結提供角色入口，免登入進班只有單行迷你輸入（非 6 格大區塊）', () => {
      vi.stubGlobal('fetch', vi.fn(async () => json([])));
      const { container } = render(withAuth(null, <LandingPage />));

      const nav = screen.getByRole('navigation', { name: '角色入口' });
      expect(within(nav).getByRole('link', { name: '教師登入' })).toBeInTheDocument();
      expect(within(nav).getByRole('link', { name: '學生登入' })).toBeInTheDocument();
      expect(within(nav).getByRole('link', { name: '家長登入' })).toBeInTheDocument();
      expect(within(nav).getByRole('link', { name: '學校行政' })).toBeInTheDocument();
      // 課堂代碼進班：獨立於角色登入連結，單行輸入框＋「進班」按鈕（不是 6 格大輸入區塊）
      const joinForm = screen.getByRole('form', { name: '免登入進班' });
      expect(within(joinForm).getByRole('textbox', { name: '課堂代碼' })).toHaveAttribute(
        'maxlength',
        '6',
      );
      expect(within(joinForm).getByRole('button', { name: '進班' })).toBeInTheDocument();
      expect(container.querySelectorAll('.grid-cols-6').length).toBe(0);
    });

    it('「學校行政」連結連到學校行政登入頁', () => {
      vi.stubGlobal('fetch', vi.fn(async () => json({ providers: [] })));
      render(withAuth(null, <LoginPage />, ['/login?role=school']));

      expect(screen.getByRole('heading', { name: '學校行政登入' })).toBeInTheDocument();
    });

    it('旁聽驗證成功後存入獨立旁聽憑證並直入旁聽教室，不覆蓋登入 token', async () => {
      const user = userEvent.setup();
      setToken('existing-login-token');
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: unknown) => {
          const url = String(input);
          if (url.includes('/public/live-sessions')) {
            return json([
              {
                sessionId: 'session-1',
                lessonTitle: '水的循環',
                teacherDisplayName: '林老師',
                subject: '自然',
                gradeBand: '國中',
                auditRequired: true,
              },
            ]);
          }
          if (url.includes('/audit')) {
            return json({
              sessionId: 'session-1',
              participantId: 'participant-1',
              nodeRole: 'observer',
              wsToken: 'audit-ws-token',
              anonAlias: '觀課-01',
            });
          }
          return json([]);
        }),
      );
      render(
        withAuth(
          null,
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/sessions/:id/audit" element={<p>旁聽教室已載入</p>} />
          </Routes>,
        ),
      );

      await user.click(await screen.findByRole('button', { name: '申請旁聽' }));

      const codeInputs = await within(await screen.findByRole('dialog')).findAllByRole('textbox');
      await user.type(cellAt(codeInputs, 0), '123456');
      await user.click(screen.getByRole('button', { name: '驗證並進入旁聽' }));

      await waitFor(() => {
        expect(screen.getByText('旁聽教室已載入')).toBeInTheDocument();
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(JSON.parse(sessionStorage.getItem('comclass.audit.session-1') ?? '{}')).toEqual({
        sessionId: 'session-1',
        token: 'audit-ws-token',
        anonAlias: '觀課-01',
      });
      expect(sessionStorage.getItem('comclass.token')).toBe('existing-login-token');
    });
  });

  describe('P1-1 今日課表進入課堂', () => {
    it('教師今日課表的進行中課堂可按「進入課堂」並呼叫進班 API', async () => {
      setToken('teacher-token');
      const user = userEvent.setup();
      const fetchMock = vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/schedules/today')) return json(TODAY_SCHEDULE);
        if (url.includes('/sessions/session-1/enter')) {
          return json({
            sessionId: 'session-1',
            participantId: 'participant-1',
            nodeRole: 'lead',
            wsToken: 'ws-token',
            status: 'live',
            activeBlockId: null,
            anonAlias: 'T-01',
            displayName: '教師使用者',
          });
        }
        return json([]);
      });
      vi.stubGlobal('fetch', fetchMock);

      render(
        withAuth(
          'teacher',
          <Routes>
            <Route path="/teacher" element={<TeacherDashboardPage />} />
            <Route path="/sessions/:id/lead" element={<span>授課畫面</span>} />
          </Routes>,
          ['/teacher'],
        ),
      );

      await user.click(await screen.findByRole('button', { name: '進入課堂 自然課' }));

      await waitFor(() => {
        expect(screen.getByText('授課畫面')).toBeInTheDocument();
      });
      expect(window.sessionStorage.getItem('comclass.lead.session-1')).toContain('ws-token');
    });

    it('學生今日課表的進行中課堂可按「進入課堂」', async () => {
      setToken('student-token');
      const user = userEvent.setup();
      const fetchMock = vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/schedules/today')) return json(TODAY_SCHEDULE);
        if (url.includes('/sessions/session-1/enter')) {
          return json({
            sessionId: 'session-1',
            participantId: 'participant-1',
            nodeRole: 'student',
            wsToken: 'ws-token',
            status: 'live',
            activeBlockId: null,
            anonAlias: 'S-01',
            displayName: '學生使用者',
          });
        }
        return json([]);
      });
      vi.stubGlobal('fetch', fetchMock);

      render(
        withAuth(
          'student',
          <Routes>
            <Route path="/student" element={<StudentDashboardPage />} />
            <Route path="/sessions/:id/student" element={<span>學生課堂</span>} />
          </Routes>,
          ['/student'],
        ),
      );

      await user.click(await screen.findByRole('button', { name: '進入課堂 自然課' }));

      await waitFor(() => {
        expect(screen.getByText('學生課堂')).toBeInTheDocument();
      });
      expect(window.sessionStorage.getItem('comclass.student.session-1')).toContain('ws-token');
    });
  });
});
