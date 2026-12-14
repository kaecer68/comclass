/**
 * R1（M7.8-A）教案授權與公開範圍文案單一真相檔。
 *
 * 舊版 LessonEditorPage 與 TeacherLessonsPage 各有一份 LICENSE_LABELS，
 * R1 合併到這裡（比照 status-labels.ts），避免同一個授權兩種說法。
 */

export const LICENSE_LABELS: Record<string, string> = {
  cc_by: 'CC BY',
  cc_by_sa: 'CC BY-SA',
  cc_by_nc_sa: 'CC BY-NC-SA',
  all_rights_reserved: '保留所有權利',
};

export const VISIBILITY_LABELS: Record<string, string> = {
  private: '僅自己',
  org_plc: '機構內共享',
  public: '公開（社群可衍生）',
};

export const ALL_RIGHTS_RESERVED_LABEL = '保留所有權利';

export function licenseLabel(value: string | null | undefined): string {
  if (!value) return ALL_RIGHTS_RESERVED_LABEL;
  return LICENSE_LABELS[value] ?? value;
}

export function visibilityLabel(value: string | null | undefined): string {
  if (!value) return '僅自己';
  return VISIBILITY_LABELS[value] ?? value;
}
