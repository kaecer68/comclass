import type { RoleKey } from './role-theme.js';

/**
 * R1 外殼空間判定（視覺規格 §2.1）。
 *
 * 依「路由 ＋ 權限」決定外殼，而不是只看角色：
 * - `/teacher*` 且角色為 teacher／org_admin／super_admin → 教師空間（72px Icon Rail + 底部 TabBar + SpaceChips）
 * - `/student*` 且角色為 student → 學生空間
 * - 其餘（`/school*`、`/parent*`）→ 既有側邊欄外殼
 *
 * 行政角色進入教師工作台時，導覽一律用教師身分（effectiveRole），
 * 但帳號選單仍顯示真實身分徽章。
 */
export type ShellSpace = 'teacher' | 'student' | 'legacy';

export interface ShellSpaceInfo {
  /** 外殼類型 */
  space: ShellSpace;
  /** 導覽使用的角色；legacy 空間為 null（沿用側邊欄） */
  effectiveRole: RoleKey | null;
}

const TEACHER_CAPABLE_ROLES = ['teacher', 'org_admin', 'super_admin'];

export function resolveShellSpace(
  pathname: string,
  role: string | null | undefined,
): ShellSpaceInfo {
  if (role === 'student') {
    if (pathname.startsWith('/student')) {
      return { space: 'student', effectiveRole: 'student' };
    }
    return { space: 'legacy', effectiveRole: null };
  }
  if (role && TEACHER_CAPABLE_ROLES.includes(role) && pathname.startsWith('/teacher')) {
    return { space: 'teacher', effectiveRole: 'teacher' };
  }
  return { space: 'legacy', effectiveRole: null };
}
