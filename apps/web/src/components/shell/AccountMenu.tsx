import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeftRight, ChevronDown, LogOut } from 'lucide-react';
import { useAuth } from '../../lib/auth-context.js';
import { roleBadgeClass, roleTheme } from '../../lib/role-theme.js';
import { AppIcon } from '../AppIcon.js';
import { cx } from '../ui/cx.js';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * 帳號選單（R1 視覺規格 §2.3）。
 * - md 以上：320px popover，置於膠囊下方右對齊
 * - md 以下：底部滑出卡
 * - 內容：身分摘要、身分切換（僅多身分者）、登出
 */
export function AccountMenu() {
  const { user, org, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
        return;
      }
      if (event.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  if (!user) return null;

  const theme = roleTheme(user.role);
  const roleLabel = theme.label;
  const canSwitchToTeacher = user.role === 'super_admin' || user.role === 'org_admin';
  const inTeacherWorkspace = location.pathname.startsWith('/teacher');
  const switchPath = inTeacherWorkspace ? '/school' : '/teacher';
  const switchLabel = inTeacherWorkspace ? '切換至校務治理' : '切換至教師工作台';
  const initial = user.displayName.slice(0, 1);

  function handleLogout() {
    setOpen(false);
    logout();
    navigate('/login', { replace: true });
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`個人帳號管理與身分切換（目前身分：${roleLabel} ${user.displayName}）`}
        className={cx(
          'inline-flex min-h-12 items-center gap-2 rounded-full border-2 px-2.5 pr-3 text-left focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
          theme.frame,
        )}
      >
        <span
          className={cx(
            'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-title font-bold',
            theme.solid,
            theme.onSolid,
          )}
          aria-hidden="true"
        >
          {initial}
        </span>
        <span className="max-w-16 truncate text-body font-bold text-text-primary sm:max-w-24">
          {user.displayName}
        </span>
        <span
          className={cx(
            'hidden shrink-0 items-center rounded-full border-2 px-2 py-1 text-meta font-bold sm:inline-flex sm:px-2.5',
            roleBadgeClass(user.role),
          )}
        >
          {roleLabel}
        </span>
        <AppIcon icon={ChevronDown} className="h-4 w-4 shrink-0 text-text-secondary" />
      </button>

      {open ? (
        <div
          ref={panelRef}
          role="menu"
          aria-label="帳號選單"
          className={cx(
            'fixed inset-x-0 bottom-0 z-50 max-h-[80dvh] overflow-y-auto rounded-t-hero bg-surface-elevated p-3 shadow-overlay',
            'md:absolute md:inset-x-auto md:bottom-auto md:right-0 md:top-full md:mt-2 md:w-[320px] md:rounded-hero',
          )}
        >
          <div className="mb-2 rounded-tile bg-surface-panel p-3">
            <div className="flex items-center gap-2">
              <span
                className={cx(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-title font-bold',
                  theme.solid,
                  theme.onSolid,
                )}
                aria-hidden="true"
              >
                {initial}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-title font-bold text-text-primary">
                  {user.displayName}
                </span>
                <span className="block truncate text-meta text-text-secondary">{user.email}</span>
              </span>
            </div>
            <p className="mt-2 truncate text-meta text-text-secondary">{org?.name ?? ''}</p>
            <span
              className={cx(
                'mt-2 inline-flex items-center rounded-full border-2 px-2.5 py-1 text-meta font-bold',
                roleBadgeClass(user.role),
              )}
            >
              {roleLabel}
            </span>
          </div>

          {canSwitchToTeacher ? (
            <Link
              to={switchPath}
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex min-h-12 items-center gap-2 rounded-control px-3 text-title font-semibold text-text-primary hover:bg-surface-panel focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
            >
              <AppIcon icon={ArrowLeftRight} />
              {switchLabel}
            </Link>
          ) : null}

          <button
            type="button"
            role="menuitem"
            onClick={handleLogout}
            aria-label="登出"
            className="flex min-h-12 w-full items-center gap-2 rounded-control px-3 text-title font-semibold text-accent-warn hover:bg-surface-panel focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
          >
            <AppIcon icon={LogOut} />
            登出
          </button>
        </div>
      ) : null}
    </div>
  );
}
