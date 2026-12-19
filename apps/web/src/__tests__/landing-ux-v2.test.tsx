import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { LandingPage } from '../pages/LandingPage.js';
import { StudentSessionPage } from '../pages/StudentSessionPage.js';
import { HubAlliancePage } from '../pages/hub/HubAlliancePage.js';

/**
 * 首頁 UX v2（Gemini 審查後優化）：
 * 1. 無公開即時教學時不外露空狀態提示
 * 2. 首屏右側為真實產品畫面預覽（有 alt）
 * 3. 第二屏不含工程術語（術語改放頁尾與 /hub/alliance）
 * 4. 角色卡有對應 CTA
 * 5. 免登入進班：獨立迷你輸入＋/join?code= 帶入
 */

const anonymous: AuthContextValue = {
  user: null,
  org: null,
  loading: false,
  error: null,
  refresh: async () => {},
  logout: vi.fn(),
};

function json(body: unknown) {
  return Promise.resolve({
    ok: true,
    status: 200,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response);
}

const hubItem = {
  id: 'hub-r1',
  title: '牛頓慣性互動課',
  subject: '自然科學',
  gradeBand: '國中',
  durationBucket: '15 分鐘',
  trustTier: 'classroom_tested',
};

function stubFetch(options: { live?: unknown; hubItems?: unknown[] } = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.includes('/public/live-sessions')) return json(options.live ?? []);
      if (url.includes('/hub-api/v1/resources')) {
        const items = options.hubItems ?? [];
        return json({ items, total: items.length });
      }
      return json([]);
    }),
  );
}

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="loc">{`${location.pathname}${location.search}`}</p>;
}

function renderLanding(node: ReactNode = <LandingPage />) {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <ToastProvider>
        <AuthContext.Provider value={anonymous}>
          <Routes>
            <Route path="/" element={node} />
            <Route path="*" element={<LocationProbe />} />
          </Routes>
        </AuthContext.Provider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('首頁 UX v2', () => {
  it('沒有公開即時教學時不顯示空狀態提示，區塊標題簡化為「Learn Hub 活教案精選」', async () => {
    stubFetch({ hubItems: [hubItem] });
    renderLanding();
    expect(await screen.findByText('牛頓慣性互動課')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Learn Hub 活教案精選' })).toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(/目前沒有公開即時教學/);
    expect(screen.queryByText('正在進行公開課')).not.toBeInTheDocument();
  });

  it('有公開即時課時才顯示「正在進行公開課」', async () => {
    stubFetch({
      hubItems: [hubItem],
      live: [
        {
          sessionId: 'session-1',
          lessonTitle: '水的循環',
          teacherDisplayName: '林老師',
          subject: '自然',
          gradeBand: '國中',
          auditRequired: false,
        },
      ],
    });
    renderLanding();
    expect(await screen.findByText('水的循環')).toBeInTheDocument();
    expect(screen.getByText('正在進行公開課')).toBeInTheDocument();
  });

  it('Hub 與公開課都沒有內容時整塊隱藏，不露出「空城」', async () => {
    stubFetch();
    renderLanding();
    await screen.findByRole('heading', { name: '無論你是哪個角色，馬上開始使用' });
    await vi.waitFor(() => {
      expect(screen.queryByText('載入精選內容')).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('heading', { name: 'Learn Hub 活教案精選' })).not.toBeInTheDocument();
    expect(screen.queryByText('精選內容即將推出')).not.toBeInTheDocument();
  });

  it('首屏右側預覽是帶 alt 與尺寸的產品畫面，三個頁籤各自對應一張圖', () => {
    stubFetch();
    renderLanding();
    const first = screen.getByRole('img', { name: /Learn Hub 教案列表畫面/ });
    expect(first).toHaveAttribute('src', '/landing/open.webp');
    expect(first).toHaveAttribute('width', '1280');
    expect(first).toHaveAttribute('height', '800');
    fireEvent.click(screen.getByRole('tab', { name: 'AI 智學' }));
    expect(screen.getByRole('img', { name: /AI 評分規準畫面/ })).toHaveAttribute(
      'src',
      '/landing/ai.webp',
    );
  });

  it('第二屏與首屏預覽不含工程術語（AGPL／OIDC／TURN／Fork），術語只留頁尾', () => {
    stubFetch();
    renderLanding();
    const whySection = screen.getByRole('heading', { name: '為什麼現在需要班聯網？' }).closest('section');
    expect(whySection).not.toBeNull();
    expect(whySection?.textContent ?? '').not.toMatch(/AGPL|OIDC|TURN|TLS|Fork/);
    const tablist = screen.getByRole('tablist', { name: '三大特色' }).parentElement;
    expect(tablist?.textContent ?? '').not.toMatch(/AGPL|OIDC|TURN|TLS|Fork/);
    expect(screen.getByText('AGPL-3.0-only 開源核心・無廠商鎖定')).toBeInTheDocument();
    expect(screen.getByText('支援標準 OIDC 與開放架構')).toBeInTheDocument();
  });

  it('三張角色卡都有對應行動連結', () => {
    stubFetch();
    renderLanding();
    expect(screen.getByRole('link', { name: '免費試做 1 堂互動微課 →' })).toHaveAttribute(
      'href',
      '/hub/create',
    );
    expect(screen.getByRole('link', { name: '輸入課堂代碼進班 →' })).toHaveAttribute('href', '/join');
    expect(screen.getByRole('link', { name: '試看公開互動課程' })).toHaveAttribute('href', '/hub');
    expect(screen.getByRole('link', { name: '了解免費自架與縣市專區 →' })).toHaveAttribute(
      'href',
      '/hub/alliance',
    );
  });

  it('免登入進班：輸入代碼自動轉大寫並去除非英數，送出帶 ?code= 到 /join', () => {
    stubFetch();
    renderLanding();
    const form = screen.getByRole('form', { name: '免登入進班' });
    const input = within(form).getByRole('textbox', { name: '課堂代碼' });
    fireEvent.change(input, { target: { value: 'ab-12cd9' } });
    expect(input).toHaveValue('AB12CD');
    fireEvent.click(within(form).getByRole('button', { name: '進班' }));
    expect(screen.getByTestId('loc')).toHaveTextContent('/join?code=AB12CD');
  });

  it('免登入進班：未輸入代碼也不會是死胡同，仍導向 /join', () => {
    stubFetch();
    renderLanding();
    fireEvent.click(screen.getByRole('button', { name: '進班' }));
    expect(screen.getByTestId('loc')).toHaveTextContent('/join');
  });
});

describe('StudentSessionPage ?code= 帶入', () => {
  it('從 /join?code=ab12cd 自動帶入課堂代碼並啟用進班', () => {
    render(
      <MemoryRouter initialEntries={['/join?code=ab12cd']}>
        <ToastProvider>
          <Routes>
            <Route path="/join" element={<StudentSessionPage />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(screen.getByLabelText('課堂代碼')).toHaveValue('AB12CD');
    expect(screen.getByRole('button', { name: '進班' })).toBeEnabled();
  });

  it('沒有 code 參數時代碼為空、進班按鈕停用', () => {
    render(
      <MemoryRouter initialEntries={['/join']}>
        <ToastProvider>
          <Routes>
            <Route path="/join" element={<StudentSessionPage />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(screen.getByLabelText('課堂代碼')).toHaveValue('');
    expect(screen.getByRole('button', { name: '進班' })).toBeDisabled();
  });
});

describe('/hub/alliance 技術與授權細節', () => {
  it('收納從首頁下放的 AGPL／OIDC／TURN／Fork 說明', () => {
    stubFetch();
    render(
      <MemoryRouter initialEntries={['/hub/alliance']}>
        <ToastProvider>
          <HubAlliancePage />
        </ToastProvider>
      </MemoryRouter>,
    );
    const section = screen
      .getByRole('heading', { name: '給教網中心與資訊組長：技術與授權細節' })
      .closest('section');
    expect(section?.textContent ?? '').toMatch(/AGPL-3\.0-only/);
    expect(section?.textContent ?? '').toMatch(/OIDC/);
    expect(section?.textContent ?? '').toMatch(/TURN\/TLS/);
    expect(section?.textContent ?? '').toMatch(/Fork/);
  });
});
