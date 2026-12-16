import type {
  AnnotationPin as AnnotationPinData,
  PublishedGradeForStudent,
  RubricSnapshot,
} from '@comclass/contracts';
import { LEVEL_ORDER } from '../../lib/assignment-labels.js';
import { LevelIndicator } from './RubricLevelButtons.js';
import { AnnotationPin } from './AnnotationPin.js';

export interface StudentFeedbackPanelProps {
  grade: PublishedGradeForStudent;
  /** 評分標準快照（含 showScoreToStudents）；老師未開放時為 null */
  rubricSnapshot: RubricSnapshot | null;
  /** 作業滿分（學生端資料未提供時只顯示得分） */
  maxScore?: number | null;
  /** 老師在作品上留下的標記 */
  annotations?: AnnotationPinData[];
  /** 作品旋轉角度（0／90／180／270） */
  rotationDeg?: number;
}

function overallLevelKey(grade: PublishedGradeForStudent) {
  const selections = Object.values(grade.rubricSelections);
  if (selections.length === 0) return null;
  return selections.reduce((worst, selection) => {
    const worstIndex = LEVEL_ORDER.indexOf(worst);
    const currentIndex = LEVEL_ORDER.indexOf(selection.levelKey);
    return currentIndex > worstIndex ? selection.levelKey : worst;
  }, selections[0]!.levelKey);
}

/**
 * 學生端已發布回饋。
 *
 * - 只在老師已發布回饋時才渲染（由上層控制）。
 * - 分數需老師開放顯示才出現；等第明細為唯讀。
 * - 老師標記以唯讀標記釘呈現，不可點擊也沒有 tabindex。
 */
export function StudentFeedbackPanel({
  grade,
  rubricSnapshot,
  maxScore,
  annotations,
  rotationDeg = 0,
}: StudentFeedbackPanelProps) {
  const levelKey = overallLevelKey(grade);
  // 分數需老師開放顯示才出現；沒有滿分欄位時只顯示得分。
  const scoreVisible = rubricSnapshot?.showScoreToStudents === true && grade.finalScore !== null;
  const scoreText = !scoreVisible
    ? null
    : typeof maxScore === 'number' && maxScore > 0
      ? `${grade.finalScore} / ${maxScore}`
      : `${grade.finalScore} 分`;
  const marks = annotations ?? [];

  return (
    <section aria-label="老師已發布回饋" className="grid min-w-0 gap-4">
      <div className="grid min-w-0 gap-1 rounded-tile bg-surface-panel p-3">
        <p className="text-title font-bold text-text-primary">老師給你的具體回饋（優先顯示）</p>
        <p className="min-w-0 break-words text-body text-text-primary">
          {grade.teacherComment.trim().length > 0
            ? grade.teacherComment
            : '老師這次沒有留下文字回饋，等第與分數仍可參考。'}
        </p>
      </div>

      {levelKey || scoreText ? (
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          {levelKey ? <LevelIndicator levelKey={levelKey} /> : null}
          {scoreText ? (
            <span className="text-title font-bold tabular-nums text-text-primary">{scoreText}</span>
          ) : null}
        </div>
      ) : null}

      {rubricSnapshot && rubricSnapshot.criteria.length > 0 ? (
        <div className="grid min-w-0 gap-2">
          <p className="text-title font-bold text-text-primary">各向度等第明細</p>
          <ul className="grid min-w-0 gap-2">
            {rubricSnapshot.criteria.map((criterion) => {
              const selection = grade.rubricSelections[criterion.id];
              return (
                <li
                  key={criterion.id}
                  className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-tile border border-border-subtle bg-surface-panel p-3"
                >
                  <span className="min-w-0 break-words text-body text-text-primary">
                    {criterion.title}
                  </span>
                  {selection ? (
                    <LevelIndicator levelKey={selection.levelKey} />
                  ) : (
                    <span className="text-body text-text-secondary">尚未評等</span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {marks.length > 0 ? (
        <div className="grid min-w-0 gap-2">
          <p className="text-title font-bold text-text-primary">老師在你的作品上的標記</p>
          <div className="preview-stage">
            <div
              className="preview-sheet relative mx-auto w-full max-w-[420px] rounded-tile border border-border-subtle bg-surface-elevated p-4"
              style={{ transform: `rotate(${rotationDeg}deg)` }}
            >
              <p className="min-w-0 break-words text-body text-text-secondary">
                老師在你的作品上標記了 {marks.length} 處。
              </p>
              {marks.map((pin, index) => (
                <AnnotationPin
                  key={pin.id}
                  pin={pin}
                  rotationDeg={rotationDeg}
                  readonly
                  index={index + 1}
                />
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
