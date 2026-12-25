import { useEffect, useState } from 'react';
import type { CourseGradebookResponse, GradebookCell } from '@comclass/contracts';
import { FileSpreadsheet } from 'lucide-react';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { formatDateTime } from '../../lib/assignment-labels.js';
import { AppButton } from '../ui/AppButton.js';
import { AppIcon } from '../AppIcon.js';
import { Card, SectionHeader, Stat } from '../ui/Card.js';
import { StatusPill } from '../ui/Chip.js';
import { EmptyState, ErrorState, Skeleton } from '../ui/StateViews.js';
import { GradeOverrideDialog } from './GradeOverrideDialog.js';
import { GradeChangeLog } from './GradeChangeLog.js';
import type { GradeChangeEntry } from './GradeChangeLog.js';

const STATUS_LABEL: Record<GradebookCell['status'], string> = {
  graded: '已批改',
  pending: '待批改',
  returned: '已退回',
  missing: '未交',
  ungraded: '待批改',
};

export interface CourseGradebookPanelProps {
  courseId: string;
  courseName?: string;
}

/**
 * 平時成績冊。
 * - 以全班完整學生名單為主軸（缺交生顯示「未交」，不顯示 0 或空白）。
 * - 分組作業每位組員各自獨立一列。
 * - CSV 由後端產生，前端不自行組字串，也不把下載網址印在畫面。
 */
export function CourseGradebookPanel({ courseId, courseName }: CourseGradebookPanelProps) {
  const [data, setData] = useState<CourseGradebookResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [changes, setChanges] = useState<GradeChangeEntry[]>([]);
  const [override, setOverride] = useState<{
    gradeEntryId: string;
    studentName: string;
    currentScore: number | null;
    maxScore: number;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data) return;
    const logs = data.auditLogs ?? [];
    setChanges(
      logs.map((log) => ({
        studentName: log.studentName,
        beforeScore: log.beforeScore,
        afterScore: log.afterScore ?? 0,
        reason: log.reason,
        changedAt: formatDateTime(log.createdAt),
        actorName: log.actorName,
      })),
    );
  }, [data]);

  useEffect(() => {
    const token = getToken();
    if (!token || !courseId) return;
    let active = true;
    setLoading(true);
    setError(null);
    void apiClient
      .getCourseGradebook(courseId, token)
      .then((response) => {
        if (active) setData(response);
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
  }, [courseId, reloadToken]);

  async function handleExport() {
    const token = getToken();
    if (!token) return;
    setExporting(true);
    try {
      const blob = await apiClient.downloadGradebookCsv(courseId, token);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'gradebook.csv';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setExporting(false);
    }
  }

  async function handleOverride(newScore: number, reason: string) {
    if (!override) return;
    const token = getToken();
    if (!token) return;
    setSaving(true);
    try {
      await apiClient.overrideGrade(
        override.gradeEntryId,
        { gradeEntryId: override.gradeEntryId, newFinalScore: newScore, reason },
        token,
      );
      setOverride(null);
      setReloadToken((value) => value + 1);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <Skeleton rows={4} label="成績冊載入中" />;
  if (error && !data) {
    return <ErrorState title="載入成績冊失敗" message={error} onRetry={() => setReloadToken((v) => v + 1)} />;
  }
  if (!data) return null;

  const maxScoreOf = (cell: GradebookCell): number => {
    const column = data.columns.find((item) => item.distributionId === cell.distributionId);
    return column?.maxScore ?? 0;
  };

  return (
    <div className="grid min-w-0 gap-4">
      <Card>
        <SectionHeader
          title={`平時成績冊與校務系統匯出（全班 ${data.students.length} 人完整名單）`}
          action={
            <AppButton
              variant="primary"
              icon={<AppIcon icon={FileSpreadsheet} />}
              loading={exporting}
              onClick={handleExport}
            >
              匯出校務系統試算表
            </AppButton>
          }
        />
        <p className="mt-1 break-words text-body text-text-secondary">
          以班級全體學生名單為主軸，自動納入缺交學生並將分組作業展開為每位組員獨立成績，匯出試算表不漏人。
        </p>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Stat
            value={data.classAverage === null ? '—' : data.classAverage}
            label={data.courseName ?? courseName ? `班級平均（${data.courseName ?? courseName}）` : '班級平均'}
          />
          <Stat value={`${Math.round(data.submissionRate * 100)}%`} label="繳交率" />
        </div>
      </Card>

      {data.students.length === 0 ? (
        <EmptyState title="目前沒有學生資料" description="這個班級還沒有在籍學生。" />
      ) : (
        <>
          {/* 桌面表格 */}
          <div className="hidden min-w-0 min-[900px]:block">
            <table className="w-full table-fixed border-collapse text-left">
              <caption className="sr-only">平時成績冊</caption>
              <thead>
                <tr>
                  <th scope="col" className="border border-border-subtle bg-surface-panel p-2">
                    座號／姓名
                  </th>
                  <th scope="col" className="border border-border-subtle bg-surface-panel p-2">
                    繳交型態
                  </th>
                  {data.columns.map((column) => (
                    <th key={column.distributionId} scope="col" className="border border-border-subtle bg-surface-panel p-2">
                      <span className="break-words text-meta font-bold text-text-primary">
                        {column.title}
                      </span>
                    </th>
                  ))}
                  <th scope="col" className="border border-border-subtle bg-surface-panel p-2">
                    狀態
                  </th>
                  <th scope="col" className="border border-border-subtle bg-surface-panel p-2">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.students.map((student) => (
                  <tr key={student.studentId}>
                    <th scope="row" className="border border-border-subtle p-2 text-left">
                      <span className="break-words text-body font-bold text-text-primary">
                        {student.studentName}
                      </span>
                    </th>
                    <td className="border border-border-subtle p-2 text-body text-text-secondary">
                      {student.cells[0]?.groupName ?? '個人'}
                    </td>
                    {student.cells.map((cell) => (
                      <td key={cell.distributionId} className="border border-border-subtle p-2">
                        {cell.isMissing ? (
                          <StatusPill tone="warn">
                            <span aria-label="未繳交">未交</span>
                          </StatusPill>
                        ) : cell.finalScore !== null ? (
                          <span className="text-body tabular-nums text-text-primary">
                            {cell.finalScore} / {maxScoreOf(cell)}
                          </span>
                        ) : (
                          <span className="text-body tabular-nums text-text-secondary">—</span>
                        )}
                      </td>
                    ))}
                    <td className="border border-border-subtle p-2 text-meta text-text-secondary">
                      {STATUS_LABEL[student.cells[0]?.status ?? 'ungraded']}
                    </td>
                    <td className="border border-border-subtle p-2">
                      {student.cells.map((cell) =>
                        cell.gradeEntryId ? (
                          <AppButton
                            key={cell.distributionId}
                            variant="outline"
                            className="mr-2"
                            aria-label={`修改分數：${student.studentName}・${data.columns.find((c) => c.distributionId === cell.distributionId)?.title ?? ''}`}
                            onClick={() =>
                              setOverride({
                                gradeEntryId: cell.gradeEntryId!,
                                studentName: student.studentName,
                                currentScore: cell.finalScore,
                                maxScore: maxScoreOf(cell),
                              })
                            }
                          >
                            修改分數
                          </AppButton>
                        ) : null,
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 手機卡片 */}
          <ul className="grid min-w-0 gap-3 min-[900px]:hidden">
            {data.students.map((student) => (
              <li
                key={student.studentId}
                className="grid min-w-0 gap-2 rounded-tile border border-border-subtle bg-surface-elevated p-3"
              >
                <p className="min-w-0 break-words text-title font-bold text-text-primary">
                  {student.studentName}
                </p>
                <ul className="grid min-w-0 gap-1">
                  {student.cells.map((cell) => (
                    <li key={cell.distributionId} className="flex min-w-0 flex-wrap justify-between gap-2">
                      <span className="min-w-0 truncate text-meta text-text-secondary">
                        {data.columns.find((c) => c.distributionId === cell.distributionId)?.title}
                      </span>
                      {cell.isMissing ? (
                        <StatusPill tone="warn">
                          <span aria-label="未繳交">未交</span>
                        </StatusPill>
                      ) : (
                        <span className="text-body tabular-nums text-text-primary">
                          {cell.finalScore ?? '—'} / {maxScoreOf(cell)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-2">
                  {student.cells.map((cell) =>
                    cell.gradeEntryId ? (
                      <AppButton
                        key={cell.distributionId}
                        variant="outline"
                        aria-label={`修改分數：${student.studentName}`}
                        onClick={() =>
                          setOverride({
                            gradeEntryId: cell.gradeEntryId!,
                            studentName: student.studentName,
                            currentScore: cell.finalScore,
                            maxScore: maxScoreOf(cell),
                          })
                        }
                      >
                        修改分數
                      </AppButton>
                    ) : null,
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <GradeChangeLog entries={changes} />

      <GradeOverrideDialog
        key={override?.gradeEntryId ?? 'closed'}
        open={override !== null}
        onClose={() => setOverride(null)}
        studentName={override?.studentName ?? ''}
        currentScore={override?.currentScore ?? null}
        maxScore={override?.maxScore ?? 100}
        submitting={saving}
        onConfirm={handleOverride}
      />
    </div>
  );
}
