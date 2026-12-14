import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeftRight,
  BookOpen,
  FileText,
  FolderOpen,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  NotebookPen,
  PlayCircle,
  ShieldCheck,
  Users,
  Video,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Button, GlassPanel, SPRING_DEFAULT } from '@comclass/ui';
import { roleHomePath, useAuth } from '../lib/auth-context.js';
import { AppIcon } from './AppIcon.js';

const NAV_ACTIVE_CLASS = 'border border-accent-primary/40 bg-accent-primary/10 text-accent-primary';
const NAV_CLASS =
  'flex min-h-12 items-center gap-3 rounded-xl border border-transparent px-3 py-3 font-semibold text-text-secondary transition-colors hover:bg-surface-panel hover:text-text-primary';

const ROLE_LABELS: Record<string, string> = {
  super_admin: '平台治理',
  org_admin: '機構管理',
  teacher: '教師',
  student: '學生',
  parent: '家長',
};

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

function roleNavLinks(role: string): NavItem[] {
  if (role === 'super_admin' || role === 'org_admin') {
    return [
      { to: '/school', label: '機構總覽', icon: LayoutDashboard },
      { to: '/school/courses', label: '班級管理', icon: GraduationCap },
      { to: '/school/users', label: '人員與角色', icon: Users },
      { to: '/school/portfolios', label: '全校歷程', icon: NotebookPen },
      { to: '/school/video', label: '影音與錄影政策', icon: Video },
      { to: '/school/ai', label: 'AI 治理', icon: ShieldCheck },
    ];
  }
  if (role === 'teacher') {
    return [
      { to: '/teacher', label: '教師首頁', icon: LayoutDashboard },
      { to: '/teacher/courses', label: '我的班級', icon: GraduationCap },
      { to: '/teacher/lessons', label: '教案庫', icon: BookOpen },
      { to: '/teacher/sessions', label: '課堂管理', icon: PlayCircle },
      { to: '/teacher/students', label: '班級學生', icon: Users },
      { to: '/teacher/impact', label: '影響力證明', icon: ShieldCheck },
    ];
  }
  if (role === 'student') {
    return [
      { to: '/student', label: '學生首頁', icon: LayoutDashboard },
      { to: '/student/courses', label: '我的班級', icon: GraduationCap },
      { to: '/student/pre-class', label: '課前預習', icon: BookOpen },
      { to: '/student/review', label: '課後回放', icon: PlayCircle },
      { to: '/student/portfolio', label: '學習歷程', icon: FolderOpen },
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

export function RoleShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const role = user?.role;
  const links = role ? roleNavLinks(role) : [];
  const homePath = role ? roleHomePath(role) : '/login';
  const canSwitchToTeacher = role === 'super_admin' || role === 'org_admin';

  function handleLogout() {
    logout();
    navigate('/login', { replace: true });
  }

  const navList = (
    <>
      {links.map((link) => (
        <NavLink
          key={link.to}
          to={link.to}
          end={link.to === homePath}
          onClick={() => setMenuOpen(false)}
          className={({ isActive }) =>
            `${NAV_CLASS} ${isActive ? NAV_ACTIVE_CLASS : ''}`
          }
        >
          <AppIcon icon={link.icon} />
          {link.label}
        </NavLink>
      ))}
      {canSwitchToTeacher ? (
        <NavLink to="/teacher" end onClick={() => setMenuOpen(false)} className={NAV_CLASS}>
          <AppIcon icon={ArrowLeftRight} />
          切換教師工作台
        </NavLink>
      ) : null}
    </>
  );

  return (
    <div className="min-h-screen bg-surface-canvas text-text-primary">
      <header className="border-b border-border-subtle bg-surface-glass backdrop-blur-[20px]">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="text-2xl font-bold">ComClass</span>
            <span className="rounded-full bg-surface-panel px-3 py-2 text-sm font-semibold">
              {user?.displayName ?? '載入中'} · {ROLE_LABELS[user?.role ?? ''] ?? '訪客'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              className="min-h-12 md:hidden"
              aria-label="切換選單"
              onClick={() => setMenuOpen((value) => !value)}
            >
              <AppIcon icon={Menu} />
              切換選單
            </Button>
            <Button
              variant="secondary"
              className="min-h-12"
              onClick={handleLogout}
            >
              <AppIcon icon={LogOut} />
              登出
            </Button>
          </div>
        </div>
        {menuOpen ? (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={SPRING_DEFAULT}
            className="grid gap-2 border-t border-border-subtle px-4 py-3 md:hidden"
          >
            {navList}
          </motion.div>
        ) : null}
      </header>

      <div className="mx-auto flex max-w-[1600px] gap-4 px-4 py-4">
        <aside className="hidden w-64 shrink-0 md:block">
          <GlassPanel className="grid gap-2 rounded-2xl p-4">
            {navList}
          </GlassPanel>
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
