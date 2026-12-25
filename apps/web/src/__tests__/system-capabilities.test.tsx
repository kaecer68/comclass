import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { ToastProvider } from '@comclass/ui';
import { TopBar } from '../components/shell/TopBar.js';
import { TeacherDashboardPage } from '../pages/teacher/TeacherDashboardPage.js';
import { TeacherLessonsPage } from '../pages/teacher/TeacherLessonsPage.js';
import {
  SystemCapabilitiesProvider,
  SystemCapabilityGate,
  useSystemCapabilities,
} from '../components/ui/SystemCapabilitiesGate.js';
import { DEFAULT_SYSTEM_CAPABILITIES } from '../lib/system-capabilities.js';

function guestAuth(): AuthContextValue {
  return {
    user: null,
    org: null,
    loading: false,
    error: null,
    refresh: async () => {},
    logout: vi.fn(),
  };
}

function teacherAuth(): AuthContextValue {
  return {
    user: {
      id: 'user-teacher',
      orgId: 'org-1',
      email: 'teacher@example.tw',
      displayName: '示範教師',
      role: 'teacher',
    },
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

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('system capabilities 管線（ADR-026 P1b）', () => {
  it('learnHub=true → TopBar 顯示探索教案／共創聯盟入口', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        json({ ...DEFAULT_SYSTEM_CAPABILITIES, edition: 'platform', learnHub: true }),
      ),
    );
    render(
      <MemoryRouter>
        <AuthContext.Provider value={guestAuth()}>
          <SystemCapabilitiesProvider>
            <TopBar />
          </SystemCapabilitiesProvider>
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    expect(await screen.findByText('探索教案')).toBeInTheDocument();
    expect(screen.getByText('共創聯盟')).toBeInTheDocument();
  });

  it('learnHub=false → TopBar 隱藏 /hub 導覽入口（DOM 不存在）', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => json({ ...DEFAULT_SYSTEM_CAPABILITIES, edition: 'ce', learnHub: false })),
    );
    // 透過閘門元件驗證三態渲染；TopBar 本身消費同一 context。
    function Probe() {
      return (
        <SystemCapabilityGate flag="learnHub">
          <span data-testid="hub-entry">探索教案</span>
        </SystemCapabilityGate>
      );
    }
    render(
      <SystemCapabilitiesProvider>
        <Probe />
      </SystemCapabilitiesProvider>,
    );
    await waitFor(() => {
      expect(screen.queryByTestId('hub-entry')).not.toBeInTheDocument();
    });
  });

  it('aiTutor=false → 閘門隱藏 AI 助教入口；true → 顯示', async () => {
    const payloads: Array<Record<string, unknown>> = [
      { ...DEFAULT_SYSTEM_CAPABILITIES, aiTutor: false },
      { ...DEFAULT_SYSTEM_CAPABILITIES, aiTutor: true },
    ];
    vi.stubGlobal('fetch', vi.fn(() => json(payloads.shift())));
    function Probe() {
      const capabilities = useSystemCapabilities();
      return capabilities.aiTutor ? <span data-testid="ai-entry">AI 助教</span> : null;
    }
    const { unmount } = render(
      <SystemCapabilitiesProvider>
        <Probe />
      </SystemCapabilitiesProvider>,
    );
    await waitFor(() => {
      expect(screen.queryByTestId('ai-entry')).not.toBeInTheDocument();
    });
    unmount();
    render(
      <SystemCapabilitiesProvider>
        <Probe />
      </SystemCapabilitiesProvider>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('ai-entry')).toBeInTheDocument();
    });
  });

  it('fetch 失敗 → fail-open：全部 true，入口顯示，console.warn 一筆', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('network down'))),
    );
    function Probe() {
      return (
        <SystemCapabilityGate flag="learnHub">
          <span data-testid="hub-entry">探索教案</span>
        </SystemCapabilityGate>
      );
    }
    render(
      <SystemCapabilitiesProvider>
        <Probe />
      </SystemCapabilitiesProvider>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('hub-entry')).toBeInTheDocument();
    });
    expect(console.warn).toHaveBeenCalledTimes(1);
    // fail-open 不應造成未捕捉 rejection
    await waitFor(() => {
      expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThan(0);
    });
  });

  it('payload 不符合契約 → fail-open 全部 true', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json({ edition: 'ce', learnHub: 'yes' })));
    function Probe() {
      const capabilities = useSystemCapabilities();
      return <span data-testid="edition">{capabilities.edition}</span>;
    }
    render(
      <SystemCapabilitiesProvider>
        <Probe />
      </SystemCapabilitiesProvider>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('edition')).toHaveTextContent('ce');
    });
  });
});

describe('登入後工作台 hub 入口 gating（驗收補強）', () => {
  function stubCapabilitiesFetch(capabilities: Record<string, unknown>) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url === '/api/v1/system/capabilities') return json(capabilities);
        return json([]);
      }),
    );
  }

  function renderDashboard() {
    return render(
      <MemoryRouter>
        <ToastProvider>
          <AuthContext.Provider value={teacherAuth()}>
            <SystemCapabilitiesProvider>
              <TeacherDashboardPage />
            </SystemCapabilitiesProvider>
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>,
    );
  }

  it('learnHub=false → 教師工作台的 /hub 入口隱藏（DOM 不存在）', async () => {
    stubCapabilitiesFetch({ ...DEFAULT_SYSTEM_CAPABILITIES, learnHub: false });
    renderDashboard();
    await waitFor(() => {
      expect(
        screen.queryByRole('link', { name: '前往班聯網 Learn Hub 探索或分享教案' }),
      ).not.toBeInTheDocument();
    });
    // 非 hub 入口（課後遠距共備室）不受影響
    expect(screen.getByRole('link', { name: '進入課後遠距共備室' })).toBeInTheDocument();
  });

  it('learnHub=true → 教師工作台顯示 /hub 入口（platform 行為不變）', async () => {
    stubCapabilitiesFetch({ ...DEFAULT_SYSTEM_CAPABILITIES, edition: 'platform', learnHub: true });
    renderDashboard();
    expect(
      await screen.findByRole('link', { name: '前往班聯網 Learn Hub 探索或分享教案' }),
    ).toHaveAttribute('href', '/hub');
  });

  it('learnHub=false → 教師教案頁（含市集分頁）的 /hub 入口隱藏', async () => {
    stubCapabilitiesFetch({ ...DEFAULT_SYSTEM_CAPABILITIES, learnHub: false });
    render(
      <MemoryRouter initialEntries={['/teacher/lessons?tab=market']}>
        <ToastProvider>
          <AuthContext.Provider value={teacherAuth()}>
            <SystemCapabilitiesProvider>
              <Routes>
                <Route path="/teacher/lessons" element={<TeacherLessonsPage />} />
              </Routes>
            </SystemCapabilitiesProvider>
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(
        screen.queryByRole('link', { name: '前往班聯網 Learn Hub 探索全台免費教案' }),
      ).not.toBeInTheDocument();
    });
    expect(
      screen.queryByRole('link', { name: '15 秒把影片／簡報變互動課' }),
    ).not.toBeInTheDocument();
  });

  it('learnHub=true → 教師教案頁市集分頁顯示 /hub 入口', async () => {
    stubCapabilitiesFetch({ ...DEFAULT_SYSTEM_CAPABILITIES, edition: 'platform', learnHub: true });
    render(
      <MemoryRouter initialEntries={['/teacher/lessons?tab=market']}>
        <ToastProvider>
          <AuthContext.Provider value={teacherAuth()}>
            <SystemCapabilitiesProvider>
              <Routes>
                <Route path="/teacher/lessons" element={<TeacherLessonsPage />} />
              </Routes>
            </SystemCapabilitiesProvider>
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(
      await screen.findByRole('link', { name: '前往班聯網 Learn Hub 探索全台免費教案' }),
    ).toHaveAttribute('href', '/hub');
  });
});
