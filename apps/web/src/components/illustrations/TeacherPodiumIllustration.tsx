/**
 * 教師講台插畫（R1 角色具象插畫，視覺規格 §4.2）。
 * 內聯 SVG、雙色、幾何構成；色彩只來自 design-tokens。
 */
export function TeacherPodiumIllustration({ className = 'h-16 w-16' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      aria-hidden="true"
      focusable="false"
      fill="none"
    >
      <rect x="4" y="4" width="56" height="56" rx="14" className="fill-role-teacher-soft" />
      <rect
        x="37"
        y="11"
        width="17"
        height="13"
        rx="3"
        className="fill-surface-elevated stroke-role-teacher"
        strokeWidth="2"
      />
      <path d="M40 16 L45 19 L50 15" className="stroke-role-teacher" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M40 20 L51 20" className="stroke-role-teacher" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M45.5 24 L45.5 28" className="stroke-role-teacher" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="26" cy="24" r="7" className="fill-role-teacher" />
      <path d="M14 48 C14 39 20 34 26 34 C32 34 38 39 38 48 Z" className="fill-role-teacher" />
      <path d="M13 48 L39 48 L35 60 L17 60 Z" className="fill-surface-elevated stroke-role-teacher" strokeWidth="2" />
    </svg>
  );
}
