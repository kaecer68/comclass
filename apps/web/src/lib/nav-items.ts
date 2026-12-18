/**
 * R1（M7.8-A）全站導覽單一資料表。
 *
 * 視覺規格 §2.7：四個導覽項目（首頁／進班交流／內容生態／班級管理或我的學習），
 * Icon Rail、底部 Tab Bar、次導覽晶片列三處共用這份資料，避免各處各寫一套。
 */
import { useMemo } from 'react';
import { GraduationCap, House, Library, MessagesSquare, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ModuleFlags } from './module-flags.js';

export type NavSpaceKey = 'home' | 'comm' | 'eco' | 'space';

export interface NavItemDef {
  key: NavSpaceKey;
  icon: LucideIcon;
  /** Icon Rail 的長標與 aria-label */
  railLabel: string;
  /** 底部 Tab Bar 的短標（2 字） */
  tabLabel: string;
  teacherPath: string;
  studentPath: string;
}

export const NAV_ITEMS: NavItemDef[] = [
  {
    key: 'home',
    icon: House,
    railLabel: '首頁',
    tabLabel: '首頁',
    teacherPath: '/teacher',
    studentPath: '/student',
  },
  {
    key: 'comm',
    icon: MessagesSquare,
    railLabel: '進班交流',
    tabLabel: '交流',
    teacherPath: '/teacher/community',
    studentPath: '/student/community',
  },
  {
    key: 'eco',
    icon: Library,
    railLabel: '內容生態',
    tabLabel: '生態',
    teacherPath: '/teacher/lessons',
    studentPath: '/student/content',
  },
  {
    key: 'space',
    icon: Users,
    railLabel: '班級管理／我的學習',
    tabLabel: '班級／我的',
    teacherPath: '/teacher/courses',
    studentPath: '/student/review',
  },
];

/** 學生視角的「班級管理／我的學習」改用專屬圖示與名稱 */
export const STUDENT_SPACE_ICON: LucideIcon = GraduationCap;

export interface NavChipDef {
  label: string;
  /** 完整路徑（含 query），用於比對目前位置 */
  href: string;
}

/**
 * 次導覽晶片（視覺規格 §2.8）。
 * - 內容生態（教師）：我的教案管理／分享與授權／校內共備教案／影響力證明
 * - 班級管理（教師）：我的班級／課堂管理／班級學生
 * - 我的學習（學生）：待辦與補課／課前預習／歷史紀錄與錄影／未來行事曆／學習檔案／我的班級
 * - 內容生態（學生）：無晶片
 */
export function spaceChips(
  role: string | null | undefined,
  space: NavSpaceKey,
  flags?: ModuleFlags,
): NavChipDef[] {
  if (role === 'student') {
    if (space === 'space') {
      const chips: NavChipDef[] = [
        { label: '本班課表', href: '/student/schedules' },
        { label: '待辦與補課', href: '/student/review' },
        { label: '課前預習', href: '/student/pre-class' },
        { label: '歷史紀錄與錄影', href: '/student/history' },
        { label: '未來行事曆', href: '/student/calendar' },
        { label: '學習檔案', href: '/student/portfolio' },
        { label: '我的班級', href: '/student/courses' },
        { label: '我的作業', href: '/student/assignments' },
      ];
      // recording_makeup 關閉時，待辦與補課與歷史紀錄兩個分頁不渲染
      const base = flags && !flags.recordingMakeup
        ? chips.filter(
            (chip) => chip.href !== '/student/review' && chip.href !== '/student/history',
          )
        : chips;
      if (flags?.selfDirectedPlan) {
        base.push({ label: '自主學習', href: '/student/self-directed' });
      }
      if (flags?.selfAssessmentErrorlog) {
        base.push({ label: '錯題本與自測', href: '/student/error-notebook' });
      }
      return base;
    }
    return [];
  }
  if (space === 'eco') {
    return [
      { label: '我的教案管理', href: '/teacher/lessons' },
      { label: '分享與授權', href: '/teacher/lessons?tab=share' },
      { label: '校內共備教案', href: '/teacher/lessons?tab=market' },
      { label: '影響力證明', href: '/teacher/impact' },
    ];
  }
  if (space === 'space') {
    const chips: NavChipDef[] = [
      { label: '我的班級', href: '/teacher/courses' },
      { label: '我的課表', href: '/teacher/schedules' },
      { label: '課堂管理', href: '/teacher/sessions' },
      { label: '班級學生', href: '/teacher/students' },
      { label: '學習歷程審核', href: '/teacher/portfolios' },
      { label: '作業與評量', href: '/teacher/assignments' },
    ];
    if (flags?.selfDirectedPlan) {
      chips.push({ label: '自主學習指導', href: '/teacher/self-directed' });
    }
    return chips;
  }
  return [];
}

/**
 * M8A 四角色學習歷程入口（單一對照表）。
 * 教師與學生走主導覽晶片；家長與學校行政走既有側邊欄（RoleShell）。
 */
export const PORTFOLIO_ROLE_ENTRIES = [
  { role: 'teacher', label: '學習歷程審核', href: '/teacher/portfolios' },
  { role: 'parent', label: '學習報告', href: '/parent/reports' },
  { role: 'student', label: '個人歷程', href: '/student/portfolio' },
  { role: 'school', label: '學習歷程治理', href: '/school/portfolios' },
] as const;

/** 依目前路徑決定所屬的導覽空間（視覺規格 §2.8） */
export function spaceForPath(
  pathname: string,
  role: string | null | undefined,
): NavSpaceKey {
  if (role === 'student') {
    if (pathname === '/student' || pathname === '/student/') return 'home';
    if (pathname.startsWith('/student/community')) return 'comm';
    if (pathname.startsWith('/student/content')) return 'eco';
    // 作業與評量屬於「我的學習」空間
    if (pathname.startsWith('/student/assignments')) return 'space';
    if (pathname.startsWith('/student/self-directed')) return 'space';
    if (pathname.startsWith('/student/error-notebook')) return 'space';
    return 'space';
  }
  if (pathname === '/teacher' || pathname === '/teacher/') return 'home';
  if (pathname.startsWith('/teacher/community')) return 'comm';
  if (pathname.startsWith('/teacher/lessons') || pathname.startsWith('/teacher/impact')) {
    return 'eco';
  }
  // 作業與評量屬於「班級管理」空間
  if (pathname.startsWith('/teacher/assignments')) return 'space';
  if (pathname.startsWith('/teacher/self-directed')) return 'space';
  return 'space';
}


/** 目前角色在導覽資料表中的路徑 */
export function navPathFor(item: NavItemDef, role: string | null | undefined): string {
  return role === 'student' ? item.studentPath : item.teacherPath;
}

/** 導覽項目的顯示名稱（依角色調整「班級管理／我的學習」） */
export function navLabelFor(
  item: NavItemDef,
  role: string | null | undefined,
  variant: 'rail' | 'tab',
): string {
  if (variant === 'tab') {
    if (item.key === 'space') return role === 'student' ? '我的' : '班級';
    return item.tabLabel;
  }
  if (item.key === 'space') return role === 'student' ? '我的學習' : '班級管理';
  return item.railLabel;
}

/** React hook 版本：依目前角色與路徑產生 Icon Rail／Tab Bar 用的導覽項目 */
export function useNavItems(role: string | null | undefined): NavItemDef[] {
  return useMemo(() => NAV_ITEMS, [role]);
}
