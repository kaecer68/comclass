import { NavLink } from 'react-router-dom';
import { NAV_ITEMS, STUDENT_SPACE_ICON, navLabelFor, navPathFor } from '../../lib/nav-items.js';
import { roleTheme } from '../../lib/role-theme.js';
import { AppIcon } from '../AppIcon.js';
import { cx } from '../ui/cx.js';

/**
 * Icon Rail（R1 視覺規格 §2.4）：md 以上顯示，寬 72px，4 個導覽項目。
 * 選中態＝角色淡底 + 左側 3px 角色色指示條 + aria-current="page"。
 */
export function IconRail({ role }: { role: string | null | undefined }) {
  const theme = roleTheme(role);
  return (
    <nav
      aria-label="主要導覽"
      className="sticky top-topbar hidden h-[calc(100dvh-64px)] w-rail shrink-0 border-r border-border-subtle bg-surface-elevated px-1.5 py-3 md:block"
    >
      <ul className="grid gap-1">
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
                    'relative flex min-h-[58px] w-full flex-col items-center justify-center gap-1 rounded-tile px-1 py-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                    isActive
                      ? cx(theme.soft, theme.strong)
                      : 'text-text-secondary hover:bg-surface-panel',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive ? (
                      <span
                        className={cx('absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r', theme.solid)}
                        aria-hidden="true"
                      />
                    ) : null}
                    <AppIcon icon={Icon} className="h-6 w-6" />
                    <span className="text-meta font-semibold">
                      {navLabelFor(item, role, 'rail')}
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
