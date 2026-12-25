import { Link, useLocation } from 'react-router-dom';
import { spaceChips, spaceForPath } from '../../lib/nav-items.js';
import { roleTheme } from '../../lib/role-theme.js';
import { useModuleFlags } from '../ui/ModuleGate.js';
import { cx } from '../ui/cx.js';

/**
 * 次導覽晶片列（R1 視覺規格 §2.8）。
 * - role="navigation" + aria-label
 * - 可換行（flex-wrap），不橫向捲動；6 顆晶片在 390px 會排成 2–3 行
 * - 選中態＝白底（elevated，確保疊於 canvas 上仍達 WCAG AA）+ strong 文字 + 2 角色框線 + aria-current="page"
 *
 * role 傳入「導覽身分」：行政角色在教師空間時使用 teacher，
 * 晶片與配色與真正的教師一致（帳號選單仍顯示真實身分）。
 */
export function SpaceChips({ role }: { role: string | null | undefined }) {
  const location = useLocation();
  const flags = useModuleFlags();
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
                ? cx('bg-surface-elevated', theme.strong, theme.frame)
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
