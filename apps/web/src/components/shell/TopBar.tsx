import { Link } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { useAuth } from '../../lib/auth-context.js';
import { roleHomePath } from '../../lib/auth-context.js';
import { AppIcon } from '../AppIcon.js';
import { cx } from '../ui/cx.js';
import { AccountMenu } from './AccountMenu.js';

/**
 * 固定 Top Bar（R1 視覺規格 §2.2）。
 * - 高度 64px，所有載具一致
 * - 左：品牌（連到當前身分的工作台首頁）＋行政／家長的「切換選單」
 * - 右：已登入＝使用者膠囊；未登入＝「免費註冊 / 登入」
 */
export function TopBar({
  onToggleLegacyMenu,
  legacyMenuOpen = false,
}: {
  onToggleLegacyMenu?: () => void;
  legacyMenuOpen?: boolean;
}) {
  const { user, loading } = useAuth();
  const homePath = user ? roleHomePath(user.role) : '/';

  return (
    <header className="sticky top-0 z-40 border-b border-border-subtle bg-surface-glass-strong backdrop-blur-[20px]">
      <div className="mx-auto flex h-topbar max-w-content items-center justify-between gap-3 px-4 md:px-6">
        <div className="flex min-w-0 shrink-0 items-center gap-2">
          {onToggleLegacyMenu ? (
            <button
              type="button"
              onClick={onToggleLegacyMenu}
              aria-label="切換選單"
              aria-expanded={legacyMenuOpen}
              className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-control text-text-primary hover:bg-surface-panel focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary md:hidden"
            >
              <AppIcon icon={Menu} className="h-6 w-6" />
            </button>
          ) : null}
          <Link
            to={homePath}
            aria-label="班聯網首頁"
            className="inline-flex min-h-12 min-w-12 shrink-0 items-center gap-2 rounded-control px-1 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
          >
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-accent-primary text-title font-bold text-on-accent"
              aria-hidden="true"
            >
              聯
            </span>
            <span className="hidden whitespace-nowrap text-h2 font-bold text-text-primary sm:inline">
              班聯網
            </span>
          </Link>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {loading ? null : user ? (
            <AccountMenu />
          ) : (
            <>
              <Link
                to="/hub"
                className="hidden min-h-12 items-center rounded-control px-2 text-body font-semibold text-text-secondary hover:bg-surface-panel focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary md:inline-flex"
              >
                探索教案
              </Link>
              <Link
                to="/hub/alliance"
                className="hidden min-h-12 items-center rounded-control px-2 text-body font-semibold text-text-secondary hover:bg-surface-panel focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary md:inline-flex"
              >
                共創聯盟
              </Link>
              <Link
                to="/login"
                aria-label="免費註冊或登入"
                className={cx(
                  'inline-flex min-h-12 items-center justify-center rounded-control bg-accent-primary px-5 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                )}
              >
                免費註冊 / 登入
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
