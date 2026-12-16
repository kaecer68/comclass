import { useEffect, useId, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';
import { X } from 'lucide-react';
import { AppIcon } from '../AppIcon.js';
import { cx } from './cx.js';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * 底部滑出卡（視覺規格 §3.5）：<768px 的彈窗形態。
 * Modal 在小螢幕直接以底部滑出卡呈現，兩者共用同一份面板結構。
 */
export function BottomSheet({
  title,
  description,
  titleId,
  descriptionId,
  onClose,
  panelRef,
  children,
  footer,
  wide = false,
}: {
  title: string;
  description?: string;
  titleId: string;
  descriptionId: string;
  onClose: () => void;
  panelRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      className={cx(
        'relative z-10 w-full overflow-y-auto rounded-t-hero bg-surface-elevated p-5 shadow-overlay',
        wide ? 'max-w-[720px]' : 'max-w-[520px]',
        'max-h-[86dvh] md:rounded-hero',
      )}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={titleId} className="text-h2 font-bold text-text-primary">
            {title}
          </h2>
          {description ? (
            <p id={descriptionId} className="mt-1 text-body text-text-secondary">
              {description}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="關閉"
          className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-control text-text-secondary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
        >
          <AppIcon icon={X} className="h-5 w-5" />
        </button>
      </div>
      {children}
      {footer ? <div className="mt-4 flex flex-wrap gap-2">{footer}</div> : null}
    </div>
  );
}

/**
 * 彈窗（R1 視覺規格 §3.5）。
 * - role="dialog" + aria-modal + aria-labelledby
 * - <768px 自動變成底部滑出卡
 * - 開啟時鎖住背景捲動、焦點移入、Tab 循環、Esc 關閉、關閉後焦點回到觸發元素
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<Element | null>(null);

  useEffect(() => {
    if (!open) return;
    triggerRef.current = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTarget = panelRef.current?.querySelector<HTMLElement>(FOCUSABLE);
    focusTarget?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      if (triggerRef.current instanceof HTMLElement) triggerRef.current.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (item) => item.offsetParent !== null || item === document.activeElement,
      );
      if (items.length === 0) return;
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
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center">
      <div className="absolute inset-0 bg-overlay-scrim" onClick={onClose} aria-hidden="true" />
      <BottomSheet
        title={title}
        description={description}
        titleId={titleId}
        descriptionId={descriptionId}
        onClose={onClose}
        panelRef={panelRef}
        footer={footer}
        wide={wide}
      >
        {children}
      </BottomSheet>
    </div>
  );
}
