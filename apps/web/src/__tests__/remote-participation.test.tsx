import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { RemoteJoinPage } from '../pages/RemoteJoinPage.js';
import { RemoteParticipationPanel } from '../components/RemoteParticipationPanel.js';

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

function withAuth(role: UserRole | null, node: ReactNode, initialEntries = ['/']) {
  return (
    <MemoryRouter initialEntries={initialEntries}>
      <ToastProvider>
        <AuthContext.Provider value={authValue(role)}>{node}</AuthContext.Provider>
      </ToastProvider>
    </MemoryRouter>
  );
}

const ROSTER = {
  students: [
    { userId: 'u1', displayName: '王小明' },
    { userId: 'u2', displayName: '陳小華' },
  ],
};

const WAITING = {
  waiting: [
    {
      waitingId: 'w1',
      userId: 'u1',
      displayName: '王小明',
      status: 'waiting',
      requestedAt: '2026-12-10T02:00:00.000Z',
      decidedAt: null,
    },
  ],
};

const SPEAKING = {
  pending: [
    {
      participantId: 'p1',
      userId: 'u1',
      displayName: '王小明',
      anonAlias: 'S-01',
      speakingRequested: true,
      speakingAllowed: false,
    },
  ],
  allowed: [],
};

const ATTENDANCE = {
  attendance: [
    {
      participantId: 'p1',
      userId: 'u1',
      displayName: '王小明',
      anonAlias: 'S-01',
      mode: 'remote',
      reason: null,
      firstJoinedAt: '2026-12-10T02:00:00.000Z',
      lastLeftAt: null,
      minutes: 12,
      source: 'auto',
      reviewStatus: 'pending',
    },
  ],
};

describe('M7A 遠距參與 Web', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  describe('RemoteJoinPage', () => {
    it('缺少 token 時顯示明確錯誤，不發任何請求', async () => {
      const fetchMock = vi.fn(async () => json({}));
      vi.stubGlobal('fetch', fetchMock);

      render(withAuth('student', <RemoteJoinPage />, ['/remote/join']));

      expect(await screen.findByText('遠距參與連結不完整')).toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('未登入時顯示登入連結，帶 role=student 與 returnTo', async () => {
      render(withAuth(null, <RemoteJoinPage />, ['/remote/join?token=abc']));

      expect(await screen.findByText('請先以學生帳號登入')).toBeInTheDocument();
      const link = screen.getByRole('link', { name: '前往學生登入' });
      expect(link.getAttribute('href')).toBe(
        `/login?role=student&returnTo=${encodeURIComponent('/remote/join?token=abc')}`,
      );
    });

    it('登入後呼叫 remote/join 並顯示等候狀態', async () => {
      const urls: string[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: unknown) => {
          const url = String(input);
          urls.push(url);
          if (url.includes('/remote/join')) {
            return json({ waitingId: 'w1', sessionId: 's1', status: 'waiting' });
          }
          if (url.includes('/remote/waiting/w1')) {
            return json({
              waitingId: 'w1',
              sessionId: 's1',
              status: 'waiting',
              participantId: null,
              decidedAt: null,
            });
          }
          return json({});
        }),
      );

      render(withAuth('student', <RemoteJoinPage />, ['/remote/join?token=abc']));

      expect(
        await screen.findByText('已送出遠距參與申請，等待教師核准。'),
      ).toBeInTheDocument();
      expect(urls.some((url) => url.includes('/api/v1/remote/join'))).toBe(true);
    });

    it('教師核准後把 wsToken 存入 sessionStorage 並導向學生課堂', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: unknown) => {
          const url = String(input);
          if (url.includes('/remote/join')) {
            return json({ waitingId: 'w1', sessionId: 's1', status: 'waiting' });
          }
          if (url.includes('/remote/waiting/w1')) {
            return json({
              waitingId: 'w1',
              sessionId: 's1',
              status: 'admitted',
              participantId: 'p1',
              wsToken: 'student-ws-token',
              decidedAt: '2026-12-10T02:05:00.000Z',
            });
          }
          return json({});
        }),
      );

      render(
        withAuth(
          'student',
          <Routes>
            <Route path="/remote/join" element={<RemoteJoinPage />} />
            <Route path="/sessions/:id/student" element={<div>學生課堂已進入</div>} />
          </Routes>,
          ['/remote/join?token=abc'],
        ),
      );

      expect(await screen.findByText('學生課堂已進入')).toBeInTheDocument();
      const stored = window.sessionStorage.getItem('comclass.student.s1');
      expect(stored).not.toBeNull();
      expect(JSON.parse(stored as string)).toEqual({
        sessionId: 's1',
        token: 'student-ws-token',
        remote: true,
      });
    });

    it('核准但缺少 wsToken 時顯示錯誤且不進入課堂', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: unknown) => {
          const url = String(input);
          if (url.includes('/remote/join')) {
            return json({ waitingId: 'w1', sessionId: 's1', status: 'waiting' });
          }
          if (url.includes('/remote/waiting/w1')) {
            return json({
              waitingId: 'w1',
              sessionId: 's1',
              status: 'admitted',
              participantId: 'p1',
              decidedAt: '2026-12-10T02:05:00.000Z',
            });
          }
          return json({});
        }),
      );

      render(withAuth('student', <RemoteJoinPage />, ['/remote/join?token=abc']));

      expect(
        await screen.findByText('教師已核准，但系統無法取得課堂連線憑證，請重新整理頁面後再試一次。'),
      ).toBeInTheDocument();
      expect(window.sessionStorage.getItem('comclass.student.s1')).toBeNull();
    });

    it('遭拒絕時顯示原因且不進入課堂', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: unknown) => {
          const url = String(input);
          if (url.includes('/remote/join')) {
            return json({ waitingId: 'w1', sessionId: 's1', status: 'rejected' });
          }
          return json({});
        }),
      );

      render(withAuth('student', <RemoteJoinPage />, ['/remote/join?token=abc']));

      expect(await screen.findByText('教師已拒絕您的遠距參與申請。')).toBeInTheDocument();
      expect(window.sessionStorage.getItem('comclass.student.s1')).toBeNull();
    });
  });

  describe('RemoteParticipationPanel', () => {
    function renderPanel(props: Partial<ComponentProps<typeof RemoteParticipationPanel>> = {}) {
      return render(
        withAuth(
          'teacher',
          <RemoteParticipationPanel sessionId="s1" sessionStatus="live" {...props} />,
        ),
      );
    }

    it('名冊勾選後建立邀請並顯示一次性連結', async () => {
      setToken('teacher-token');
      const calls: Array<{ url: string; method: string; body: unknown }> = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: unknown, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? 'GET';
          calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
          if (url.includes('/remote-roster')) return json(ROSTER);
          if (url.includes('/remote-invites')) {
            return json({
              invites: [
                {
                  userId: 'u1',
                  inviteId: 'i1',
                  token: 'raw-token-value',
                  expiresAt: '2026-12-10T02:30:00.000Z',
                },
              ],
            });
          }
          if (url.includes('/remote/waiting')) return json(WAITING);
          if (url.includes('/speaking')) return json(SPEAKING);
          if (url.includes('/attendance')) return json(ATTENDANCE);
          return json({});
        }),
      );

      renderPanel();

      const rosterList = await screen.findByRole('list', { name: '本班名單' });
      const roster = within(rosterList);
      expect(roster.getByText('王小明')).toBeInTheDocument();
      fireEvent.click(roster.getByLabelText('王小明'));

      fireEvent.click(screen.getByRole('button', { name: /發送遠距邀請/ }));

      await waitFor(() => {
        const inviteCall = calls.find((call) => call.url.includes('/remote-invites'));
        expect(inviteCall).toBeDefined();
        expect(inviteCall?.method).toBe('POST');
        expect(inviteCall?.body).toEqual({ userIds: ['u1'] });
      });

      expect(
        await screen.findByText(/\/remote\/join\?token=raw-token-value/),
      ).toBeInTheDocument();
    });

    it('等候室可核准學生', async () => {
      setToken('teacher-token');
      const calls: Array<{ url: string; method: string }> = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: unknown, init?: RequestInit) => {
          const url = String(input);
          calls.push({ url, method: init?.method ?? 'GET' });
          if (url.includes('/remote-roster')) return json(ROSTER);
          if (url.includes('/remote/waiting') && (init?.method ?? 'GET') === 'POST') {
            return json({
              waitingId: 'w1',
              sessionId: 's1',
              status: 'admitted',
              participantId: 'p1',
              decidedAt: '2026-12-10T02:05:00.000Z',
            });
          }
          if (url.includes('/remote/waiting')) return json(WAITING);
          if (url.includes('/speaking')) return json(SPEAKING);
          if (url.includes('/attendance')) return json(ATTENDANCE);
          return json({});
        }),
      );

      renderPanel();

      expect(await screen.findByText('等候核准')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '核准' }));

      await waitFor(() => {
        const admit = calls.find((call) => call.url.includes('/admit'));
        expect(admit).toBeDefined();
        expect(admit?.method).toBe('POST');
      });
    });

    it('可授權學生發言', async () => {
      setToken('teacher-token');
      const calls: Array<{ url: string; method: string; body: unknown }> = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: unknown, init?: RequestInit) => {
          const url = String(input);
          calls.push({
            url,
            method: init?.method ?? 'GET',
            body: init?.body ? JSON.parse(String(init.body)) : undefined,
          });
          if (url.includes('/remote-roster')) return json(ROSTER);
          if (url.includes('/remote/waiting')) return json(WAITING);
          if (url.includes('/speaking/p1')) {
            return json({ participantId: 'p1', allowed: true });
          }
          if (url.includes('/speaking')) return json(SPEAKING);
          if (url.includes('/attendance')) return json(ATTENDANCE);
          return json({});
        }),
      );

      renderPanel();

      expect(await screen.findByText('等待教師處理')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '授權發言' }));

      await waitFor(() => {
        const grant = calls.find((call) => call.url.includes('/speaking/p1'));
        expect(grant).toBeDefined();
        expect(grant?.method).toBe('POST');
        expect(grant?.body).toEqual({ allowed: true });
      });
    });

    it('發言權一律走 REST，確保 LiveKit 權限與外部訊號同步', async () => {
      setToken('teacher-token');
      const calls: Array<{ url: string; method: string; body: unknown }> = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: unknown, init?: RequestInit) => {
          const url = String(input);
          calls.push({
            url,
            method: init?.method ?? 'GET',
            body: init?.body ? JSON.parse(String(init.body)) : undefined,
          });
          if (url.includes('/remote-roster')) return json(ROSTER);
          if (url.includes('/remote/waiting')) return json(WAITING);
          if (url.includes('/speaking')) return json(SPEAKING);
          if (url.includes('/attendance')) return json(ATTENDANCE);
          return json({});
        }),
      );
      renderPanel();

      expect(await screen.findByText('等待教師處理')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '授權發言' }));

      await waitFor(() =>
        expect(
          calls.some((call) => call.url.includes('/speaking/p1') && call.method === 'POST'),
        ).toBe(true),
      );
    });

    it('可送出出席覆核', async () => {
      setToken('teacher-token');
      const calls: Array<{ url: string; method: string; body: unknown }> = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: unknown, init?: RequestInit) => {
          const url = String(input);
          calls.push({
            url,
            method: init?.method ?? 'GET',
            body: init?.body ? JSON.parse(String(init.body)) : undefined,
          });
          if (url.includes('/remote-roster')) return json(ROSTER);
          if (url.includes('/remote/waiting')) return json(WAITING);
          if (url.includes('/speaking')) return json(SPEAKING);
          if (url.includes('/attendance/u1')) {
            return json({
              userId: 'u1',
              mode: 'excused',
              reason: '病假',
              source: 'teacher',
              reviewStatus: 'approved',
              reviewedAt: '2026-12-10T02:10:00.000Z',
            });
          }
          if (url.includes('/attendance')) return json(ATTENDANCE);
          return json({});
        }),
      );

      renderPanel();

      expect(await screen.findByText('出席狀態')).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('出席狀態'), { target: { value: 'excused' } });
      fireEvent.change(screen.getByLabelText('原因'), { target: { value: '病假' } });
      fireEvent.click(screen.getByRole('button', { name: '送出覆核' }));

      await waitFor(() => {
        const patch = calls.find((call) => call.url.includes('/attendance/u1'));
        expect(patch).toBeDefined();
        expect(patch?.method).toBe('PATCH');
        expect(patch?.body).toEqual({ mode: 'excused', reason: '病假' });
      });
    });

    it('課堂結束時停止輪詢等候室', async () => {
      setToken('teacher-token');
      const fetchMock = vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/remote-roster')) return json(ROSTER);
        if (url.includes('/remote/waiting')) return json(WAITING);
        if (url.includes('/speaking')) return json(SPEAKING);
        if (url.includes('/attendance')) return json(ATTENDANCE);
        return json({});
      });
      vi.stubGlobal('fetch', fetchMock);

      render(
        withAuth(
          'teacher',
          <RemoteParticipationPanel
            sessionId="s1"
            sessionStatus="ended"
            waitingPollMs={20}
          />,
        ),
      );

      expect(await screen.findByText('等候核准')).toBeInTheDocument();
      const waitingCalls = () =>
        fetchMock.mock.calls.filter((call) => String(call[0]).includes('/remote/waiting')).length;
      const before = waitingCalls();

      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 120));
      });

      expect(waitingCalls()).toBe(before);
    });

    it('課堂進行中每 5 秒輪詢等候室', async () => {
      setToken('teacher-token');
      const fetchMock = vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/remote-roster')) return json(ROSTER);
        if (url.includes('/remote/waiting')) return json(WAITING);
        if (url.includes('/speaking')) return json(SPEAKING);
        if (url.includes('/attendance')) return json(ATTENDANCE);
        return json({});
      });
      vi.stubGlobal('fetch', fetchMock);

      render(
        withAuth(
          'teacher',
          <RemoteParticipationPanel
            sessionId="s1"
            sessionStatus="live"
            waitingPollMs={20}
          />,
        ),
      );

      expect(await screen.findByText('等候核准')).toBeInTheDocument();
      const waitingCalls = () =>
        fetchMock.mock.calls.filter((call) => String(call[0]).includes('/remote/waiting')).length;
      const before = waitingCalls();

      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 120));
      });

      expect(waitingCalls()).toBeGreaterThan(before);
    });
  });
});
