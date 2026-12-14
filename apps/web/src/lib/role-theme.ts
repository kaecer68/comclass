/**
 * R1（M7.8-A）角色識別樣式對照。
 *
 * 鐵律（視覺規格 §1.2.1）：
 * - 填色與框線用 base（role-x）
 * - 淡底上的文字用 strong（role-x-strong）
 *
 * 這裡只放 Tailwind 工具類字串，不放色碼；色碼只存在 packages/design-tokens。
 */

export type RoleKey = 'teacher' | 'student' | 'school' | 'parent';

export interface RoleTheme {
  key: RoleKey;
  /** Top Bar 身分徽章與角色膠囊上的可見文字 */
  label: string;
  /** 2px 角色框線 */
  frame: string;
  /** 淡底上的文字色 */
  strong: string;
  /** 角色淡底 */
  soft: string;
  /** 角色填色 */
  solid: string;
  /** 角色填色上的文字 */
  onSolid: string;
  /** 目前身分的光暈卡（只有當前身分那一張有） */
  glow: string;
}

/** 身分徽章文字：行政兩種角色都顯示「學校行政」 */
export const ROLE_LABELS: Record<string, string> = {
  super_admin: '學校行政',
  org_admin: '學校行政',
  teacher: '教師',
  student: '學生',
  parent: '家長',
};

const THEMES: Record<RoleKey, RoleTheme> = {
  teacher: {
    key: 'teacher',
    label: '教師',
    frame: 'border-role-teacher',
    strong: 'text-role-teacher-strong',
    soft: 'bg-role-teacher-soft',
    solid: 'bg-role-teacher',
    onSolid: 'text-on-accent',
    glow: 'glow-card-teacher',
  },
  student: {
    key: 'student',
    label: '學生',
    frame: 'border-role-student',
    strong: 'text-role-student-strong',
    soft: 'bg-role-student-soft',
    solid: 'bg-role-student',
    onSolid: 'text-on-accent',
    glow: 'glow-card-student',
  },
  school: {
    key: 'school',
    label: '學校行政',
    frame: 'border-role-school',
    strong: 'text-role-school-strong',
    soft: 'bg-role-school-soft',
    solid: 'bg-role-school',
    onSolid: 'text-on-accent',
    glow: '',
  },
  parent: {
    key: 'parent',
    label: '家長',
    frame: 'border-role-parent',
    strong: 'text-role-parent-strong',
    soft: 'bg-role-parent-soft',
    solid: 'bg-role-parent',
    onSolid: 'text-on-accent',
    glow: '',
  },
};

export function roleKeyOf(role: string | null | undefined): RoleKey {
  if (role === 'teacher') return 'teacher';
  if (role === 'student') return 'student';
  if (role === 'parent') return 'parent';
  return 'school';
}

export function roleTheme(role: string | null | undefined): RoleTheme {
  return THEMES[roleKeyOf(role)];
}

/** 角色徽章的完整 class（淡底 + strong 文字 + 2px 角色框線） */
export function roleBadgeClass(role: string | null | undefined): string {
  const theme = roleTheme(role);
  return `${theme.soft} ${theme.strong} ${theme.frame}`;
}
