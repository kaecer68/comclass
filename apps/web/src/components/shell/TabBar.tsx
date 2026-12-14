import { NavLink } from 'react-router-dom';
import { NAV_ITEMS, STUDENT_SPACE_ICON, navLabelFor, navPathFor } from '../../lib/nav-items.js';
import { roleTheme } from '../../lib/role-theme.js';
import { AppIcon } from '../AppIcon.js';
import { cx } from '../ui/cx.js';

/**
 * 底部 Tab Bar（R1 視覺規格 §2.5）：<768px 顯示，4 格等分。
 * 高度 66px + env(safe-area-inset-bottom)。
 */
export function TabBar({ role }: { role: string | null | undefined }) {
  const theme = roleTheme(role);
  return (
    <nav
      aria-label="主要導覽"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border-subtle bg-surface-glass-strong pb-[env(safe-area-inset-bottom)] backdrop-blur-[20px] md:hidden"
    >
      <ul className="grid grid-cols-4">
        {NAV_ITEMS.map((item) => {
          const Icon = item.key === 'space' && role === 'student' ? STUDENT_SPACE_ICON : item.icon;
          const path = navPathFor(item, role);
          return (
            <li key={item.key}>
              <NavLink
                to={path}
                end={item.key === 'home'}
                aria-label={navLabelFor(item, role, 'rail')}
                className={({ isActive }) =>
                  cx(
                    'flex min-h-12 flex-col items-center justify-center gap-0.5 px-1 py-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                    isActive ? theme.strong : 'text-text-secondary',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={cx(
                        'flex h-9 w-9 items-center justify-center rounded-tile',
                        isActive && theme.soft,
                      )}
                    >
                      <AppIcon icon={Icon} className="h-6 w-6" />
                    </span>
                    <span className="text-meta font-semibold">
                      {navLabelFor(item, role, 'tab')}
                    </span>
                  </>
                )}
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
