import { NavLink, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import {
  ArrowLeftRight,
  CalendarDays,
  FileText,
  GraduationCap,
  LayoutDashboard,
  NotebookPen,
  Plug,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  Video,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAuth } from '../lib/auth-context.js';
import { resolveShellSpace } from '../lib/shell-space.js';
import { AppShell } from './shell/AppShell.js';
import { AppIcon } from './AppIcon.js';
import { cx } from './ui/cx.js';

const LEGACY_NAV_CLASS =
  'flex min-h-12 items-center gap-3 rounded-control px-3 py-3 font-semibold text-text-secondary transition-colors hover:bg-surface-panel hover:text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary';

const LEGACY_NAV_ACTIVE_CLASS =
  'border border-accent-primary/40 bg-accent-primary/10 text-accent-primary';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

/** 學校行政與家長沿用既有側邊欄（R1 不做 Icon Rail 化，見視覺規格 §2.4） */
function legacyNavLinks(role: string): NavItem[] {
  if (role === 'super_admin' || role === 'org_admin') {
    return [
      { to: '/school', label: '機構總覽', icon: LayoutDashboard },
      { to: '/school/courses', label: '班級管理', icon: GraduationCap },
      { to: '/school/users', label: '人員與角色', icon: Users },
      { to: '/school/portfolios', label: '學習歷程治理', icon: NotebookPen },
      { to: '/school/video', label: '影音與錄影政策', icon: Video },
      { to: '/school/ai', label: 'AI 治理', icon: ShieldCheck },
      { to: '/school/schedules', label: '週課表', icon: CalendarDays },
      { to: '/school/calendar', label: '行事曆管理', icon: GraduationCap },
      { to: '/school/module-flags', label: '學習模組開關', icon: SlidersHorizontal },
      { to: '/school/integrations', label: '外部系統整合', icon: Plug },
    ];
  }
  if (role === 'parent') {
    return [
      { to: '/parent', label: '家長首頁', icon: LayoutDashboard },
      { to: '/parent/reports', label: '學習報告', icon: FileText },
    ];
  }
  return [];
}

/**
 * 既有頁面的外殼（R1 視覺規格 §2.1）。
 *
 * - 教師／學生：AppShell 內含 72px Icon Rail（md 以上）與底部 4 格 Tab Bar
 * - 學校行政／家長：沿用既有側邊欄，只換 Top Bar 與 token
 */
export function RoleShell({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();
  const role = user?.role ?? '';
  // 外殼依「路由 ＋ 權限」判定：行政進入 /teacher* 時改用教師空間外殼，
  // 因此側邊欄只在 legacy 空間（/school*、/parent*）出現。
  const { space } = resolveShellSpace(location.pathname, role);
  const usesRail = space !== 'legacy';
  const links = usesRail ? [] : legacyNavLinks(role);
  const canSwitchToTeacher = role === 'super_admin' || role === 'org_admin';

  const legacyNav =
    links.length === 0 ? undefined : (
      <nav aria-label="側邊導覽" className="grid gap-2">
        {links.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.to === '/school' || link.to === '/parent'}
            className={({ isActive }) =>
              cx(LEGACY_NAV_CLASS, isActive && LEGACY_NAV_ACTIVE_CLASS)
            }
          >
            <AppIcon icon={link.icon} />
            {link.label}
          </NavLink>
        ))}
        {canSwitchToTeacher ? (
          <NavLink to="/teacher" end className={LEGACY_NAV_CLASS}>
            <AppIcon icon={ArrowLeftRight} />
            切換教師工作台
          </NavLink>
        ) : null}
      </nav>
    );

  return <AppShell legacyNav={legacyNav}>{children}</AppShell>;
}
