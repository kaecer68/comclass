import { useState } from 'react';
import type { RubricCriterion, RubricLevel } from '@comclass/contracts';
import { ASSIGNMENT_LIMITS } from '@comclass/contracts';
import { LEVEL_CLASSES, LEVEL_LABELS, LEVEL_ORDER } from '../../lib/assignment-labels.js';
import { AppButton } from '../ui/AppButton.js';
import { Modal } from '../ui/Modal.js';
import { cx } from '../ui/cx.js';

function levelsOf(criterion: RubricCriterion): RubricLevel[] {
  return LEVEL_ORDER.map((key) => criterion.levels.find((level) => level.key === key)).filter(
    (level): level is RubricLevel => Boolean(level),
  );
}

function updateCriterion(
  criteria: RubricCriterion[],
  criterionId: string,
  updater: (criterion: RubricCriterion) => RubricCriterion,
): RubricCriterion[] {
  return criteria.map((criterion) => (criterion.id === criterionId ? updater(criterion) : criterion));
}

export interface RubricEditorTableProps {
  criteria: RubricCriterion[];
  onChange: (criteria: RubricCriterion[]) => void;
  /** 唯讀快照（已派發版本）：不渲染任何編輯控制項 */
  readonly?: boolean;
}

/**
 * 3 向度 × 4 級制評分規準表格（可編輯）。
 *
 * - >= 900px 呈現 <table>（table-layout: fixed，不水平捲動）。
 * - < 900px 改「向度卡片」堆疊，每張卡內 4 級以 2×2 格呈現。
 */
export function RubricEditorTable({ criteria, onChange, readonly = false }: RubricEditorTableProps) {
  const [removing, setRemoving] = useState<RubricCriterion | null>(null);
  const maxReached = criteria.length >= ASSIGNMENT_LIMITS.maxRubricCriteria;

  const setTitle = (criterion: RubricCriterion, title: string) => {
    onChange(
      updateCriterion(criteria, criterion.id, (current) => ({ ...current, title })),
    );
  };

  const setDescription = (criterion: RubricCriterion, levelKey: string, description: string) => {
    onChange(
      updateCriterion(criteria, criterion.id, (current) => ({
        ...current,
        levels: current.levels.map((level) =>
          level.key === levelKey ? { ...level, description } : level,
        ),
      })),
    );
  };

  const addCriterion = () => {
    if (maxReached) return;
    const index = criteria.length + 1;
    onChange([
      ...criteria,
      {
        id: `criterion-new-${index}`,
        title: `向度 ${index}`,
        levels: LEVEL_ORDER.map((key) => ({
          key,
          label: LEVEL_LABELS[key],
          score: 4 - LEVEL_ORDER.indexOf(key),
          description: '請填寫此等級的表現描述。',
        })),
      },
    ]);
  };

  const removeCriterion = (criterion: RubricCriterion) => {
    onChange(criteria.filter((item) => item.id !== criterion.id));
    setRemoving(null);
  };

  const headerCells = LEVEL_ORDER.map((key) => {
    const level = criteria[0]?.levels.find((item) => item.key === key);
    return (
      <th key={key} scope="col" className="min-w-0 border border-border-subtle bg-surface-panel p-2 text-left">
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            className={cx('h-2 w-2 shrink-0 rounded-full', LEVEL_CLASSES[key].dot)}
            aria-hidden="true"
          />
          <span className="text-title font-bold text-text-primary">
            {level?.label ?? LEVEL_LABELS[key]}
          </span>
          <span className="text-meta tabular-nums text-text-secondary">{level?.score ?? 0}</span>
        </span>
      </th>
    );
  });

  return (
    <div className="grid min-w-0 gap-3">
      {readonly ? (
        <p className="text-meta text-text-secondary">評分規準（已派發版本）</p>
      ) : null}

      {/* 桌面：完整表格 */}
      <div className="hidden min-w-0 min-[900px]:block">
        <table className="w-full table-fixed border-collapse text-left">
          <caption className="sr-only">評分規準表格</caption>
          <thead>
            <tr>
              <th scope="col" className="min-w-0 border border-border-subtle bg-surface-panel p-2 text-left">
                <span className="text-title font-bold text-text-primary">向度</span>
              </th>
              {headerCells}
            </tr>
          </thead>
          <tbody>
            {criteria.map((criterion) => (
              <tr key={criterion.id} className="align-top">
                <th scope="row" className="min-w-0 border border-border-subtle bg-surface-canvas p-2 text-left">
                  {readonly ? (
                    <span className="break-words text-title font-bold text-text-primary">
                      {criterion.title}
                    </span>
                  ) : (
                    <input
                      type="text"
                      value={criterion.title}
                      maxLength={80}
                      aria-label={`向度名稱：${criterion.title}`}
                      onChange={(event) => setTitle(criterion, event.target.value)}
                      className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                    />
                  )}
                  {!readonly ? (
                    <div className="mt-2">
                      <AppButton
                        variant="outline"
                        onClick={() => setRemoving(criterion)}
                        aria-label={`移除向度 ${criterion.title}`}
                      >
                        移除向度
                      </AppButton>
                    </div>
                  ) : null}
                </th>
                {levelsOf(criterion).map((level) => (
                  <td key={level.key} className="min-w-0 border border-border-subtle p-2 align-top">
                    {readonly ? (
                      <span className="break-words text-body text-text-primary">
                        {level.description}
                      </span>
                    ) : (
                      <textarea
                        rows={3}
                        value={level.description}
                        maxLength={ASSIGNMENT_LIMITS.maxRubricLevelDescriptionLength}
                        aria-label={`${criterion.title}・${level.label}描述`}
                        onChange={(event) => setDescription(criterion, level.key, event.target.value)}
                        className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated p-2 text-body text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                      />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 手機／平板：向度卡片 */}
      <div className="grid min-w-0 gap-3 min-[900px]:hidden">
        {criteria.map((criterion) => (
          <div
            key={criterion.id}
            className="grid min-w-0 gap-2 rounded-tile border border-border-subtle bg-surface-elevated p-3"
          >
            {readonly ? (
              <p className="break-words text-title font-bold text-text-primary">{criterion.title}</p>
            ) : (
              <input
                type="text"
                value={criterion.title}
                maxLength={80}
                aria-label={`向度名稱：${criterion.title}`}
                onChange={(event) => setTitle(criterion, event.target.value)}
                className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
              />
            )}
            <div className="grid min-w-0 grid-cols-2 gap-2">
              {levelsOf(criterion).map((level) => (
                <div key={level.key} className="grid min-w-0 gap-1">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={cx('h-2 w-2 shrink-0 rounded-full', LEVEL_CLASSES[level.key].dot)}
                      aria-hidden="true"
                    />
                    <span className="text-meta font-bold text-text-primary">
                      {level.label ?? LEVEL_LABELS[level.key]}
                    </span>
                  </span>
                  {readonly ? (
                    <span className="break-words text-body text-text-primary">{level.description}</span>
                  ) : (
                    <textarea
                      rows={3}
                      value={level.description}
                      maxLength={ASSIGNMENT_LIMITS.maxRubricLevelDescriptionLength}
                      aria-label={`${criterion.title}・${level.label}描述`}
                      onChange={(event) => setDescription(criterion, level.key, event.target.value)}
                      className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated p-2 text-body text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                    />
                  )}
                </div>
              ))}
            </div>
            {!readonly ? (
              <AppButton
                variant="outline"
                onClick={() => setRemoving(criterion)}
                aria-label={`移除向度 ${criterion.title}`}
              >
                移除向度
              </AppButton>
            ) : null}
          </div>
        ))}
      </div>

      {!readonly ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <AppButton variant="outline" onClick={addCriterion} disabled={maxReached}>
            ＋ 新增向度
          </AppButton>
          {maxReached ? (
            <span id="rubric-max-criteria" className="text-meta text-text-secondary">
              最多 8 個向度
            </span>
          ) : null}
        </div>
      ) : null}

      <Modal
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title="移除向度"
        description="移除後這個向度的評分描述會一併刪除，確定要移除嗎？"
        footer={
          <>
            <AppButton
              variant="primary"
              onClick={() => {
                if (removing) removeCriterion(removing);
              }}
            >
              移除向度
            </AppButton>
            <AppButton variant="ghost" onClick={() => setRemoving(null)}>
              取消
            </AppButton>
          </>
        }
      >
        <p className="break-words text-body text-text-primary">{removing?.title}</p>
      </Modal>
    </div>
  );
}
