import { useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../lib/auth-context.js';
import { resolveShellSpace } from '../../lib/shell-space.js';
import { ModuleFlagsProvider } from '../ui/ModuleGate.js';
import { IconRail } from './IconRail.js';
import { SpaceChips } from './SpaceChips.js';
import { TabBar } from './TabBar.js';
import { TopBar } from './TopBar.js';

/**
 * 全站外殼（R1 視覺規格 §2.1）。
 *
 * - 教師／學生：固定 Top Bar + 72px Icon Rail（md 以上）+ 底部 4 格 Tab Bar（<768px）
 * - 學校行政／家長：沿用既有側邊欄，只換 Top Bar 與 token（R1 不做 Icon Rail 化）
 *
 * 外殼依「路由 ＋ 權限」判定：org_admin／super_admin 進入 `/teacher*` 時
 * 一律使用教師空間外殼（見 resolveShellSpace），帳號選單仍顯示真實身分。
 */
export function AppShell({
  children,
  legacyNav,
}: {
  children: ReactNode;
  /** 行政／家長的既有側邊欄項目 */
  legacyNav?: ReactNode;
}) {
  const { user } = useAuth();
  const location = useLocation();
  const role = user?.role ?? null;
  const [menuOpen, setMenuOpen] = useState(false);
  const { space, effectiveRole } = resolveShellSpace(location.pathname, role);
  const usesRail = space !== 'legacy';

  return (
    <ModuleFlagsProvider>
      <div className="min-h-screen bg-surface-canvas text-text-primary">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-surface-elevated focus:px-4 focus:py-3 focus:text-title focus:font-semibold"
        >
          跳至主要內容
        </a>

        <TopBar
          onToggleLegacyMenu={legacyNav ? () => setMenuOpen((value) => !value) : undefined}
          legacyMenuOpen={menuOpen}
        />

        {legacyNav && menuOpen ? (
          <div className="border-b border-border-subtle bg-surface-elevated px-4 py-3 md:hidden">
            {legacyNav}
          </div>
        ) : null}

        <div className="mx-auto flex w-full max-w-content gap-0 px-4 py-4 md:gap-6 md:px-6">
          {usesRail ? <IconRail role={effectiveRole} /> : null}
          {!usesRail && legacyNav ? (
            <aside className="hidden w-64 shrink-0 md:block" aria-label="側邊導覽">
              {legacyNav}
            </aside>
          ) : null}
          <main
            id="main-content"
            className="min-w-0 flex-1 pb-[calc(66px+env(safe-area-inset-bottom)+16px)] md:pb-0"
          >
            {usesRail ? <SpaceChips role={effectiveRole} /> : null}
            {children}
          </main>
        </div>

        {usesRail ? <TabBar role={effectiveRole} /> : null}
      </div>
    </ModuleFlagsProvider>
  );
}
