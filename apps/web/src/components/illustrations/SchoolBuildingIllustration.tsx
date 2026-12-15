/**
 * 行政建築插畫（R1 角色具象插畫，視覺規格 §4.2）。
 */
export function SchoolBuildingIllustration({ className = 'h-16 w-16' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      aria-hidden="true"
      focusable="false"
      fill="none"
    >
      <rect x="4" y="4" width="56" height="56" rx="14" className="fill-role-school-soft" />
      <path d="M44 10 L44 20" className="stroke-role-school" strokeWidth="2" strokeLinecap="round" />
      <path d="M44 10 L52 13 L44 16 Z" className="fill-role-school" />
      <path d="M32 16 L54 30 L10 30 Z" className="fill-role-school" />
      <rect
        x="14"
        y="32"
        width="36"
        height="22"
        rx="3"
        className="fill-surface-elevated stroke-role-school"
        strokeWidth="2"
      />
      <rect x="19" y="37" width="5" height="17" rx="2" className="fill-role-school" />
      <rect x="29.5" y="37" width="5" height="17" rx="2" className="fill-role-school" />
      <rect x="40" y="37" width="5" height="17" rx="2" className="fill-role-school" />
    </svg>
  );
}
