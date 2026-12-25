import type { ReactNode } from 'react';
import { ParentChildIllustration } from './ParentChildIllustration.js';
import { SchoolBuildingIllustration } from './SchoolBuildingIllustration.js';
import { StudentHandIllustration } from './StudentHandIllustration.js';
import { TeacherPodiumIllustration } from './TeacherPodiumIllustration.js';

export type RoleIllustrationName =
  | 'teacher-podium'
  | 'student-hand'
  | 'school-building'
  | 'parent-child';

const ILLUSTRATIONS: Record<RoleIllustrationName, (props: { className?: string }) => ReactNode> = {
  'teacher-podium': TeacherPodiumIllustration,
  'student-hand': StudentHandIllustration,
  'school-building': SchoolBuildingIllustration,
  'parent-child': ParentChildIllustration,
};

/**
 * 角色具象插畫（R1 視覺規格 §4.2）。
 * 插畫只出現在淺色頁；投影畫面與外景頁不得使用。
 */
export function RoleIllustration({
  name,
  className = 'h-16 w-16',
}: {
  name: RoleIllustrationName;
  className?: string;
}) {
  const Illustration = ILLUSTRATIONS[name];
  return <Illustration className={className} />;
}
