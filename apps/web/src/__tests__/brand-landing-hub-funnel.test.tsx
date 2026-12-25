import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { LandingPage } from '../pages/LandingPage.js';
import { TopBar } from '../components/shell/TopBar.js';
import { TeacherDashboardPage } from '../pages/teacher/TeacherDashboardPage.js';
import { TeacherLessonsPage } from '../pages/teacher/TeacherLessonsPage.js';
import { StudentContentPage } from '../pages/student/StudentContentPage.js';
import { HubShell } from '../components/hub/HubShell.js';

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

function withAuth(role: UserRole | null, node: ReactNode, initial = '/') {
  return (
    <MemoryRouter initialEntries={[initial]}>
      <ToastProvider>
        <AuthContext.Provider value={authValue(role)}>{node}</AuthContext.Provider>
      </ToastProvider>
    </MemoryRouter>
  );
}

const hubItem = {
  id: 'hub-r1',
  authorId: 'a1',
  slug: 'newton',
  resourceType: 'interactive_video',
  title: '牛頓慣性互動課',
  summary: '用影片認識慣性',
  subject: '自然科學',
  gradeBand: '國中',
  durationBucket: '15 分鐘',
  hardwareTier: 'projector_only',
  trustTier: 'classroom_tested',
  aiProvenance: 'human',
  licenseType: 'cc_by',
  visibility: 'public',
  commerceEligible: false,
  latestVersionId: 'v1',
  forkCount: 0,
  adoptedSchoolsCount: 0,
  adoptedCountiesCount: 0,
  status: 'active',
  embedProvider: 'youtube',
  embedUrl: 'https://www.youtube-nocookie.com/embed/abc123',
};

function stubLandingFetch(options: { live?: unknown; liveReject?: boolean; hub?: unknown; hubReject?: boolean } = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.includes('/public/live-sessions')) {
        if (options.liveReject) throw new Error('live failed');
        return json(options.live ?? []);
      }
      if (url.includes('/hub-api/v1/resources')) {
        if (options.hubReject) throw new Error('hub failed');
        return json(options.hub ?? { items: [], total: 0 });
      }
      return json([]);
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe('階段 C-1 品牌首頁與 Hub 雙向導流', () => {
  it('未登入首頁顯示 v3 實景劇院 6 段骨架、新版三層融合、三大特色與三大情境卡', async () => {
    stubLandingFetch();
    render(withAuth(null, <LandingPage />));
    expect(screen.getByText('One World, One Classroom｜OMO 無界互動教學平台')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '打破教室圍牆，把世界搬進課堂' })).toBeInTheDocument();
    expect(
      screen.getByText('線上線下、教室內外、教學生態三層融合，騰出精力讓老師成為教導師。'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '免費逛活教案' })).toHaveAttribute('href', '/hub');
    expect(screen.getByRole('link', { name: '縣市自架共創' })).toHaveAttribute('href', '/hub/alliance');
    expect(
      screen.getByRole('heading', { name: 'ComClass 三大核心特色：開放・協同・AI 智學' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '一台筆電，輕鬆串聯全世界教室' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '為 108 課綱與 AI 時代重塑教與學' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: '工具容易複製，共享的教育生態無法取代' }),
    ).toBeInTheDocument();
    for (const heading of [
      '開放 Open',
      '協同 Collaborative',
      'AI 智學 AI-Guided',
      '資料自主・工具互通・教案共創',
      '班班相聯・雙師巡堂・無干擾翻轉',
      'AI 減負・個別引導・課堂即歷程',
      '翻轉教育・108 課綱',
      '學生站上講台，跨地域雙向共學',
      'AI 隨堂鷹架',
      '只給線索不代寫，課堂自動變歷程',
      '課後遠距共備・二創減壓',
      '下班在家也能輕鬆共創活教案',
      '無論你是哪個角色，馬上開始使用',
      '給老師',
      '給學生與家長',
      '給教網中心與學校',
    ]) {
      expect(screen.getByText(heading)).toBeInTheDocument();
    }
    for (const trust of [
      'AGPL-3.0-only 開源核心・無廠商鎖定',
      '純瀏覽器免安裝・相容生生用平板',
      '符合台灣個資最小化與著作權避風港規範',
      '支援標準 OIDC 與開放架構',
    ]) {
      expect(screen.getByText(trust)).toBeInTheDocument();
    }
    expect(screen.queryByText('兩個班一起上課')).not.toBeInTheDocument();
  });

  it('TopBar 顯示英文在前的 ComClass 班聯網品牌與主題切換按鈕', () => {
    render(withAuth(null, <TopBar />));
    expect(screen.getByRole('link', { name: 'ComClass 班聯網首頁' })).toBeInTheDocument();
    expect(screen.getByText('ComClass 班聯網')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '切換深色主題' })).toBeInTheDocument();
  });

  it('Learn Hub 精選卡片直達詳情，且不顯示誤導的空狀態', async () => {
    stubLandingFetch({ hub: { items: [hubItem], total: 1 } });
    render(withAuth(null, <LandingPage />));
    expect(await screen.findByText('牛頓慣性互動課')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '試看這堂課' })).toHaveAttribute('href', '/hub/resources/hub-r1');
    expect(screen.getByRole('link', { name: '查看全部教案' })).toHaveAttribute('href', '/hub');
    expect(screen.getByText('教師實戰採用')).toBeInTheDocument();
    expect(screen.getByText('15 分鐘')).toBeInTheDocument();
    expect(screen.queryByText('精選內容即將推出')).not.toBeInTheDocument();
  });

  it('公開即時課與 Hub 精選以 allSettled 互不阻塞', async () => {
    stubLandingFetch({
      liveReject: true,
      hub: { items: [hubItem], total: 1 },
    });
    const { unmount } = render(withAuth(null, <LandingPage />));
    expect(await screen.findByText('牛頓慣性互動課')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '試看這堂課' })).toBeInTheDocument();
    unmount();

    stubLandingFetch({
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
      hubReject: true,
    });
    render(withAuth(null, <LandingPage />));
    expect(await screen.findByText('水的循環')).toBeInTheDocument();
    expect(screen.getByText('公開直入')).toBeInTheDocument();
  });

  it('TopBar 未登入時提供探索教案與共創聯盟連結', () => {
    render(withAuth(null, <TopBar />));
    expect(screen.getByRole('link', { name: '探索教案' })).toHaveAttribute('href', '/hub');
    expect(screen.getByRole('link', { name: '共創聯盟' })).toHaveAttribute('href', '/hub/alliance');
  });

  it('教師工作台與教師教案頁補上 Learn Hub 導流', async () => {
    stubLandingFetch();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/lessons/public')) return json([]);
        if (url.includes('/lessons')) return json([]);
        return json([]);
      }),
    );
    const { unmount } = render(withAuth('teacher', <TeacherDashboardPage />));
    expect(screen.getByRole('link', { name: '前往班聯網 Learn Hub 探索或分享教案' })).toHaveAttribute('href', '/hub');
    unmount();

    render(
      withAuth(
        'teacher',
        <Routes>
          <Route path="/teacher/lessons" element={<TeacherLessonsPage />} />
        </Routes>,
        '/teacher/lessons',
      ),
    );
    expect(screen.getByText('延伸免費資源：班聯網 Learn Hub')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '前往班聯網 Learn Hub 探索全台免費教案' })).toHaveAttribute('href', '/hub');
    expect(screen.getByRole('link', { name: '15 秒把影片／簡報變互動課' })).toHaveAttribute('href', '/hub/create');
  });

  it('教師教案市集分頁也有 Learn Hub 導流 CTA', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/lessons/public')) return json([]);
        if (url.includes('/lessons')) return json([]);
        return json([]);
      }),
    );
    render(
      withAuth(
        'teacher',
        <Routes>
          <Route path="/teacher/lessons" element={<TeacherLessonsPage />} />
        </Routes>,
        '/teacher/lessons?tab=market',
      ),
    );
    expect(screen.getByRole('link', { name: '前往班聯網 Learn Hub 探索全台免費教案' })).toHaveAttribute('href', '/hub');
    expect(screen.getByRole('link', { name: '15 秒把影片／簡報變互動課' })).toHaveAttribute('href', '/hub/create');
  });

  it('學生內容頁提供唯讀 Learn Hub 導流且不出現教師控制項', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/public/lessons')) return json([]);
        return json([]);
      }),
    );
    render(withAuth('student', <StudentContentPage />));
    expect(screen.getByRole('link', { name: '前往班聯網 Learn Hub 探索公開互動課程' })).toHaveAttribute('href', '/hub');
    expect(screen.queryByRole('button', { name: '建立教案' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '複製並改編教案' })).not.toBeInTheDocument();
  });

  it('HubShell 在 learn.* 主機以絕對連結導回主站根網域', () => {
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { hostname: 'learn.comclass.org', protocol: 'https:' },
    });
    try {
      render(
        <MemoryRouter>
          <ToastProvider>
            <HubShell>
              <span>Hub 內容</span>
            </HubShell>
          </ToastProvider>
        </MemoryRouter>,
      );
      const link = screen.getByRole('link', { name: '進入校內教室' });
      expect(link).toHaveAttribute('href', 'https://comclass.org/');
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    }
  });

  it('HubShell 頁首提供進入校內教室連結且無禁用字眼', () => {
    render(
      <MemoryRouter>
        <ToastProvider>
          <HubShell>
            <span>Hub 內容</span>
          </HubShell>
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: '進入校內教室' })).toHaveAttribute('href', '/');
    expect(document.body.textContent ?? '').not.toMatch(
      /YouTube IFrame|youtube-nocookie|台灣法遵閘門|百寶箱・輔導團・治理|OER/,
    );
  });
});
