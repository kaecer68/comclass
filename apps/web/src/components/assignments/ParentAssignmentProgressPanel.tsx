import { useEffect, useState } from 'react';
import type { ParentAssignmentSummary, RubricLevelKey, RubricSelectionMap, RubricSnapshot } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { LEVEL_ORDER } from '../../lib/assignment-labels.js';
import { Card } from '../ui/Card.js';
import { StatusPill } from '../ui/Chip.js';
import type { StatusTone } from '../ui/Chip.js';
import { EmptyState, ErrorState, Skeleton } from '../ui/StateViews.js';
import { LevelIndicator } from './RubricLevelButtons.js';

/**
 * 家長端「孩子作業與評量進度」區塊（唯讀）。
 *
 * 紅線：
 * - 只顯示老師已統一發布的評語、總等第與分數；未發布草稿分數、其他同學資料、互評明細一律不顯示。
 * - 一律稱「評分標準」；不出現教師端控制項、匯出／下載入口、雜湊值、里程碑代號與工程字眼。
 * - 不提供催繳、提醒老師之類的動作。
 */

/**
 * 契約的 ParentAssignmentSummary 尚未帶作業滿分（API 缺口）：
 * 先用契約的作業滿分預設值 30，後端補上 maxScore 後會自動改讀回應欄位。
 */
const FALLBACK_MAX_SCORE = 30;

/** 繳交狀態的家長端白話（不得顯示教師端用語）。 */
const SUBMISSION_STATUS_TEXT: Record<ParentAssignmentSummary['submissionStatus'], string> = {
  submitted: '準時繳交',
  late: '遲交',
  missing: '尚未繳交',
  returned: '待訂正',
};

/** 後端補上作業滿分前的型別相容層（回應多帶欄位時前端自動採用）。 */
type ParentAssignmentItem = ParentAssignmentSummary & { maxScore?: number; rubricSelections?: RubricSelectionMap | null };

export interface ParentAssignmentProgressPanelProps {
  /** 孩子的學號（家長端以孩子切換列的值帶入） */
  studentId: string;
  /** 孩子顯示名（僅用於區塊的無障礙名稱） */
  studentName?: string;
}

/** 狀態膠囊：已發布回饋／尚未繳交／待訂正／已收件。 */
function resolveStatusPill(item: ParentAssignmentItem): { tone: StatusTone; label: string } {
  if (item.published) return { tone: 'neutral', label: '已發布回饋' };
  if (item.submissionStatus === 'missing') return { tone: 'warn', label: '尚未繳交' };
  if (item.submissionStatus === 'returned') return { tone: 'warn', label: '待訂正' };
  return { tone: 'live', label: '已收件 ✓' };
}

/** 作業滿分：優先用回應欄位，缺漏時用契約預設滿分。 */
function resolveMaxScore(item: ParentAssignmentItem): number {
  const value = item.maxScore;
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  return FALLBACK_MAX_SCORE;
}

/** 總等第：與學生端一致，取老師實際選取等第中最差者。 */
function overallLevelFromSelections(selections: RubricSelectionMap): RubricLevelKey | null {
  const values = Object.values(selections);
  if (values.length === 0) return null;
  return values.reduce((worst, selection) => {
    const worstIndex = LEVEL_ORDER.indexOf(worst);
    const currentIndex = LEVEL_ORDER.indexOf(selection.levelKey);
    return currentIndex > worstIndex ? selection.levelKey : worst;
  }, values[0]!.levelKey);
}

/**
 * 舊版後援：當 API 完全沒有提供 rubricSelections（undefined）時，
 * 才以「最終分數 ÷ 作業滿分」的比例回推等第；新版 API 會提供欄位（含 null）。
 */
function resolveOverallLevel(ratio: number, snapshot: RubricSnapshot | null): RubricLevelKey | null {
  if (!snapshot) return null;
  const levelScores = new Map<RubricLevelKey, number>();
  for (const criterion of snapshot.criteria) {
    for (const level of criterion.levels) {
      const current = levelScores.get(level.key);
      if (current === undefined || level.score > current) levelScores.set(level.key, level.score);
    }
  }
  const maxLevelScore = Math.max(...levelScores.values());
  if (!Number.isFinite(maxLevelScore) || maxLevelScore <= 0) return null;
  const ordered = LEVEL_ORDER.filter((key) => levelScores.has(key))
    .map((key) => ({ key, ratio: (levelScores.get(key) ?? 0) / maxLevelScore }))
    .sort((a, b) => b.ratio - a.ratio);
  if (ordered.length === 0) return null;
  for (let index = 0; index < ordered.length; index += 1) {
    const current = ordered[index]!;
    const next = ordered[index + 1];
    const threshold = next ? (current.ratio + next.ratio) / 2 : 0;
    if (ratio >= threshold) return current.key;
  }
  return ordered[ordered.length - 1]!.key;
}

/** 單份作業的一列（版面沿用共用 Row 的樣式：min-h-16、圓角、置左標題＋右側狀態）。 */
function ParentAssignmentRow({ item }: { item: ParentAssignmentItem }) {
  const pill = resolveStatusPill(item);
  const maxScore = resolveMaxScore(item);
  const finalScore = item.finalScore;
  const hasScore = item.published && finalScore !== null && Number.isFinite(finalScore);
  const showScore =
    hasScore && item.showRubricToStudents && (item.rubricSnapshot?.showScoreToStudents ?? true);
  const level =
    item.published && item.rubricSelections !== undefined
      ? item.rubricSelections
        ? overallLevelFromSelections(item.rubricSelections)
        : null
      : hasScore
        ? resolveOverallLevel((finalScore ?? 0) / maxScore, item.rubricSnapshot)
        : null;
  const comment = item.teacherComment?.trim() ?? '';

  return (
    <li className="min-w-0">
      <div className="grid min-h-16 w-full min-w-0 gap-2 rounded-tile border border-border-subtle bg-surface-panel p-3">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 truncate text-title font-bold text-text-primary" title={item.title}>
            {item.title}
          </p>
          <StatusPill tone={pill.tone} className="shrink-0">
            {pill.label}
          </StatusPill>
        </div>
        <p className="min-w-0 break-words text-meta text-text-secondary">
          繳交狀態：{SUBMISSION_STATUS_TEXT[item.submissionStatus]}
        </p>
        {item.published ? (
          <div className="grid min-w-0 gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              {level ? <LevelIndicator levelKey={level} /> : null}
              {showScore ? (
                <span className="text-title font-bold tabular-nums text-text-primary">
                  {finalScore} / {maxScore}
                </span>
              ) : null}
            </div>
            {comment ? (
              <p
                className="min-w-0 line-clamp-3 break-words text-body text-text-primary"
                title={comment}
              >
                老師評語：{comment}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

/**
 * 家長端作業進度區塊。
 *
 * - 三個條件同時成立才渲染：家長報告模組開啟、已選取孩子、孩子已核准親子綁定
 *   （綁定未核准時後端回 403，前端以錯誤狀態呈現，不顯示任何作業資料）。
 * - 旗標關閉時整個區塊不渲染（不得出現「已隱藏」之類字眼）。
 */
export function ParentAssignmentProgressPanel({
  studentId,
  studentName,
}: ParentAssignmentProgressPanelProps) {
  const [items, setItems] = useState<ParentAssignmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!studentId) {
      setItems([]);
      setLoading(false);
      return;
    }
    const token = getToken();
    if (!token) {
      setItems([]);
      setError('登入狀態已失效，請重新登入後再試。');
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    void apiClient
      .listParentAssignments(studentId, token)
      .then((response) => {
        if (!active) return;
        setItems(response.items as ParentAssignmentItem[]);
      })
      .catch((caught) => {
        if (active) setError(getErrorMessage(caught));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [studentId, reloadToken]);

  const childLabel = studentName ? `${studentName} 的作業與評量進度` : '孩子作業與評量進度';

  return (
    <section aria-label={childLabel} className="grid min-w-0 gap-3">
      <Card>
        <div className="grid min-w-0 gap-2">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <h2 className="text-h2 font-bold text-text-primary">孩子作業與評量進度</h2>
            <StatusPill tone="lock" className="shrink-0">
              已核准親子綁定 ✓
            </StatusPill>
          </div>
          <p className="min-w-0 break-words text-body text-text-secondary">
            僅顯示老師已統一發布的評語與評分標準達成摘要；不顯示未發布草稿分數、同儕互評明細與其他同學資料。
          </p>
        </div>
      </Card>

      {loading ? (
        <Skeleton rows={3} label="孩子作業進度載入中" />
      ) : error ? (
        <ErrorState
          title="載入孩子作業進度失敗"
          message={error}
          onRetry={() => setReloadToken((value) => value + 1)}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="尚無作業紀錄"
          description="老師指派作業並完成發布後，孩子的繳交狀態與回饋會出現在這裡。"
        />
      ) : (
        <ul className="grid min-w-0 gap-3">
          {items.map((item) => (
            <ParentAssignmentRow key={item.distributionId} item={item} />
          ))}
        </ul>
      )}
    </section>
  );
}
