import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../lib/auth-context.js';
import { spaceChips, spaceForPath } from '../../lib/nav-items.js';
import { roleTheme } from '../../lib/role-theme.js';
import { useModuleFlags } from '../ui/ModuleGate.js';
import { cx } from '../ui/cx.js';

/**
 * 次導覽晶片列（R1 視覺規格 §2.8）。
 * - role="navigation" + aria-label
 * - 可換行（flex-wrap），不橫向捲動；6 顆晶片在 390px 會排成 2–3 行
 * - 選中態＝角色淡底 + strong 文字 + 2px 角色框線 + aria-current="page"
 */
export function SpaceChips() {
  const { user } = useAuth();
  const location = useLocation();
  const flags = useModuleFlags();
  const role = user?.role ?? null;
  const space = spaceForPath(location.pathname, role);
  const items = spaceChips(role, space, flags);
  if (items.length === 0) return null;

  const theme = roleTheme(role);
  const current = `${location.pathname}${location.search}`;

  return (
    <nav role="navigation" aria-label="次導覽" className="mb-4 flex flex-wrap gap-2">
      {items.map((item) => {
        const active = item.href === current;
        return (
          <Link
            key={item.href}
            to={item.href}
            aria-current={active ? 'page' : undefined}
            className={cx(
              'inline-flex min-h-12 items-center rounded-full border-2 px-4 text-body font-bold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
              active
                ? cx(theme.soft, theme.strong, theme.frame)
                : 'border-border-subtle bg-surface-elevated text-text-secondary',
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
