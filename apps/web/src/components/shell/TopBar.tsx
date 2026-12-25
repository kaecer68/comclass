import { Link } from 'react-router-dom';
import { Menu, Moon, Sun } from 'lucide-react';
import { useAuth } from '../../lib/auth-context.js';
import { roleHomePath } from '../../lib/auth-context.js';
import { useThemePreference } from '../../lib/theme-preference.js';
import { AppIcon } from '../AppIcon.js';
import { cx } from '../ui/cx.js';
import { SystemCapabilityGate } from '../ui/SystemCapabilitiesGate.js';
import { AccountMenu } from './AccountMenu.js';

/**
 * 固定 Top Bar（UI/UX SSOT v2.0 §3／§4）。
 * - 高度 64px，所有載具一致
 * - 左：品牌（ComClass 班聯網，連到當前身分的工作台首頁）＋行政／家長的「切換選單」
 * - 右：主題切換＋（已登入＝使用者膠囊；未登入＝探索教案／共創聯盟／「免費註冊 / 登入」）
 */
export function TopBar({
  onToggleLegacyMenu,
  legacyMenuOpen = false,
}: {
  onToggleLegacyMenu?: () => void;
  legacyMenuOpen?: boolean;
}) {
  const { user, loading } = useAuth();
  const { theme, toggleTheme } = useThemePreference();
  const homePath = user ? roleHomePath(user.role) : '/';

  return (
    <header className="sticky top-0 z-40 border-b border-border-subtle bg-surface-glass-strong backdrop-blur-[20px]">
      <div className="mx-auto flex h-topbar max-w-content items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4 md:px-6">
        <div className="flex min-w-0 shrink-0 items-center gap-2">
          {onToggleLegacyMenu ? (
            <button
              type="button"
              onClick={onToggleLegacyMenu}
              aria-label="切換選單"
              aria-expanded={legacyMenuOpen}
              className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-control text-text-primary hover:bg-surface-panel focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text md:hidden"
            >
              <AppIcon icon={Menu} className="h-6 w-6" />
            </button>
          ) : null}
          <Link
            to={homePath}
            aria-label="ComClass 班聯網首頁"
            className="inline-flex min-h-12 min-w-12 shrink-0 items-center gap-2 rounded-control px-1 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text"
          >
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-accent-primary text-title font-bold text-on-accent"
              aria-hidden="true"
            >
              聯
            </span>
            <span className="hidden whitespace-nowrap text-title font-bold text-brand-indigo sm:inline md:text-h2">
              ComClass 班聯網
            </span>
          </Link>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {loading ? null : user ? (
            <>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? '切換淺色主題' : '切換深色主題'}
                aria-pressed={theme === 'dark'}
                className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-control text-text-secondary hover:bg-surface-panel hover:text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text"
              >
                <AppIcon icon={theme === 'dark' ? Sun : Moon} className="h-5 w-5" />
              </button>
              <AccountMenu />
            </>
          ) : (
            <>
              <SystemCapabilityGate flag="learnHub">
                <Link
                  to="/hub"
                  className="hidden min-h-12 items-center rounded-control px-2.5 text-title font-semibold text-text-secondary hover:bg-surface-panel hover:text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text md:inline-flex"
                >
                  探索教案
                </Link>
                <Link
                  to="/hub/alliance"
                  className="hidden min-h-12 items-center rounded-control px-2.5 text-title font-semibold text-text-secondary hover:bg-surface-panel hover:text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text md:inline-flex"
                >
                  共創聯盟
                </Link>
              </SystemCapabilityGate>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? '切換淺色主題' : '切換深色主題'}
                aria-pressed={theme === 'dark'}
                className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-control text-text-secondary hover:bg-surface-panel hover:text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text"
              >
                <AppIcon icon={theme === 'dark' ? Sun : Moon} className="h-5 w-5" />
              </button>
              <Link
                to="/login"
                aria-label="免費註冊或登入"
                className={cx(
                  'inline-flex min-h-12 items-center justify-center rounded-full bg-accent-primary px-4 text-landing-label font-semibold text-on-accent hover:bg-accent-primary-hover focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text sm:px-5 sm:text-title',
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
