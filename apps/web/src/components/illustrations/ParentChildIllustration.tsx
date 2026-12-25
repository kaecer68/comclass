/**
 * 家長親子插畫（R1 角色具象插畫，視覺規格 §4.2）。
 */
export function ParentChildIllustration({ className = 'h-16 w-16' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      aria-hidden="true"
      focusable="false"
      fill="none"
    >
      <rect x="4" y="4" width="56" height="56" rx="14" className="fill-role-parent-soft" />
      <path
        d="M32 12 C28 8 22 11 24 16 C25.5 20 32 24 32 24 C32 24 38.5 20 40 16 C42 11 36 8 32 12 Z"
        className="fill-role-parent"
      />
      <circle cx="22" cy="30" r="7" className="fill-role-parent" />
      <path d="M11 52 C11 43 16 39 22 39 C28 39 33 43 33 52 Z" className="fill-role-parent" />
      <circle cx="44" cy="36" r="5" className="fill-role-parent" />
      <path d="M36 52 C36 45 40 42 44 42 C48 42 52 45 52 52 Z" className="fill-role-parent" />
      <path d="M31 45 L37 46" className="stroke-role-parent" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
