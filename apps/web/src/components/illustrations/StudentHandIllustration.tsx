/**
 * 學生舉手插畫（R1 角色具象插畫，視覺規格 §4.2）。
 */
export function StudentHandIllustration({ className = 'h-16 w-16' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      aria-hidden="true"
      focusable="false"
      fill="none"
    >
      <rect x="4" y="4" width="56" height="56" rx="14" className="fill-role-student-soft" />
      <circle cx="50" cy="14" r="4" className="fill-role-student" />
      <path d="M32 46 L32 30" className="stroke-role-student" strokeWidth="4" strokeLinecap="round" />
      <circle cx="26" cy="26" r="7" className="fill-role-student" />
      <path d="M14 46 C14 37 19 33 26 33 C33 33 38 37 38 46 Z" className="fill-role-student" />
      <rect x="8" y="52" width="48" height="8" rx="4" className="fill-surface-elevated stroke-role-student" strokeWidth="2" />
    </svg>
  );
}
