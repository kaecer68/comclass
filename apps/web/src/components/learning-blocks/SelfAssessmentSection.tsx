import { useEffect, useState } from 'react';
import { useToast } from '@comclass/ui';
import type { SelfAssessment, SelfAssessmentAttemptResult } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { AppButton } from '../ui/AppButton.js';
import { Card } from '../ui/Card.js';
import { Chip, StatusPill } from '../ui/Chip.js';
import { EmptyState, ErrorState, Skeleton } from '../ui/StateViews.js';

export interface AssessmentPreset {
  subject: string | null;
  unitName: string | null;
}

export function SelfAssessmentSection({ preset }: { preset: AssessmentPreset | null }) {
  const toast = useToast();
  const [items, setItems] = useState<SelfAssessment[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<SelfAssessmentAttemptResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    void apiClient
      .listStudentSelfAssessments(undefined, token)
      .then((response) => {
        if (active) setItems(response.items);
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
  }, [reloadToken]);

  const visibleItems = (items ?? []).filter((item) => {
    if (preset?.subject && item.subject !== preset.subject) return false;
    if (preset?.unitName && item.unitName !== preset.unitName) return false;
    return true;
  });

  useEffect(() => {
    setSelectedId(null);
    setAnswers({});
    setResult(null);
    setImported(false);
    setFormError(null);
  }, [preset?.subject, preset?.unitName]);

  const selected = visibleItems.find((item) => item.id === selectedId) ?? null;
  const unanswered = selected ? selected.questions.length - Object.keys(answers).length : 0;

  function choose(item: SelfAssessment) {
    setSelectedId(item.id);
    setAnswers({});
    setResult(null);
    setImported(false);
    setFormError(null);
  }

  async function submitAnswers() {
    if (!selected) return;
    setFormError(null);
    if (selected.questions.length === 0) {
      setFormError('此評測沒有題目');
      return;
    }
    if (selected.questions.some((question) => answers[question.id] === undefined)) {
      setFormError(`還有 ${unanswered} 題沒有作答`);
      return;
    }
    const token = getToken();
    setSubmitting(true);
    try {
      const response = await apiClient.submitSelfAssessmentAttempt(selected.id, answers, token);
      setResult(response);
    } catch (caught) {
      setFormError(getErrorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  }

  async function importErrors() {
    if (!selected || !result) return;
    const token = getToken();
    setImporting(true);
    try {
      await apiClient.importAssessmentErrors(selected.id, result.attemptId, token);
      setImported(true);
      toast.show({ title: '已把答錯題目收進「我的錯題本」✓', variant: 'success' });
    } catch (caught) {
      setFormError(getErrorMessage(caught));
    } finally {
      setImporting(false);
    }
  }

  if (loading) return <Skeleton rows={2} label="自我評測載入中" />;
  if (error) {
    return (
      <ErrorState
        title="載入自我評測失敗"
        message={error}
        onRetry={() => setReloadToken((value) => value + 1)}
      />
    );
  }

  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h2 className="text-h2 font-bold text-text-primary">單元自我評測</h2>
        <StatusPill tone="neutral">個人練習・不計入正式成績</StatusPill>
      </div>
      <p className="break-words text-body text-text-secondary">
        這份練習只給你自己看，不會計入成績，也不會讓家長或老師看到你的每一題。
      </p>

      {visibleItems.length === 0 ? (
        <EmptyState
          title={preset ? '目前範圍沒有自我評測題組' : '目前沒有自我評測題組'}
          description={preset ? '可以先從錯題本開始複習。' : '老師建立題組後會出現在這裡。'}
        />
      ) : (
        <>
          <div className="grid min-w-0 gap-3">
            {visibleItems.map((item) => {
              const active = item.id === selectedId;
              const answered = result?.assessmentId === item.id ? result : null;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => choose(item)}
                  className={`grid min-w-0 gap-2 rounded-tile border p-3 text-left focus-ring ${
                    active
                      ? 'border-role-student bg-role-student-soft'
                      : 'border-border-subtle bg-surface-elevated'
                  }`}
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Chip>
                      {item.subject}｜{item.unitName}
                    </Chip>
                    <StatusPill tone="neutral">
                      {answered
                        ? `已作答・答對 ${answered.correctCount} / ${answered.totalCount} 題（僅自己可見）`
                        : '尚未作答'}
                    </StatusPill>
                  </div>
                  <p className="break-words text-title font-bold text-text-primary">{item.title}</p>
                  <p className="text-meta tabular-nums text-text-secondary">
                    共 {item.questions.length} 題
                  </p>
                </button>
              );
            })}
          </div>

          {selected ? (
            <Card className="grid min-w-0 gap-4">
              <div className="min-w-0">
                <h3 className="break-words text-h2 font-bold text-text-primary">{selected.title}</h3>
                <p className="text-meta text-text-secondary">
                  {selected.subject}｜{selected.unitName}
                </p>
              </div>
              {formError ? (
                <p id="assessment-error" role="alert" className="break-words text-body font-semibold text-text-primary">
                  {formError}
                </p>
              ) : null}
              <ol className="grid min-w-0 gap-3">
                {selected.questions.map((question, qIndex) => {
                  const answeredResult = result?.results.find(
                    (item) => item.questionId === question.id,
                  );
                  return (
                    <li
                      key={question.id}
                      className="grid min-w-0 gap-2 rounded-tile border border-border-subtle bg-surface-panel p-3"
                    >
                      <p className="break-words text-title font-bold text-text-primary">
                        {qIndex + 1}. {question.stem}
                      </p>
                      <fieldset className="grid min-w-0 gap-1">
                        <legend className="sr-only">第 {qIndex + 1} 題選項</legend>
                        {question.options.map((option, optionIndex) => (
                          <label
                            key={optionIndex}
                            className="flex min-h-12 min-w-0 cursor-pointer items-center gap-2 rounded-control border border-border-subtle bg-surface-elevated px-3 py-2 text-body text-text-primary"
                          >
                            <input
                              type="radio"
                              name={`assessment-${selected.id}-${question.id}`}
                              className="h-5 w-5 shrink-0"
                              value={optionIndex}
                              checked={answers[question.id] === optionIndex}
                              disabled={result !== null}
                              onChange={() =>
                                setAnswers((current) => ({ ...current, [question.id]: optionIndex }))
                              }
                            />
                            <span className="min-w-0 break-words">{option}</span>
                          </label>
                        ))}
                      </fieldset>
                      {answeredResult ? (
                        <div className="grid min-w-0 gap-1 rounded-tile bg-surface-elevated p-2">
                          <StatusPill tone={answeredResult.isCorrect ? 'live' : 'warn'}>
                            {answeredResult.isCorrect ? '答對' : '答錯'}
                          </StatusPill>
                          <p className="break-words text-body text-text-secondary">
                            正確選項：{question.options[answeredResult.correctIndex] ?? ''}
                          </p>
                          {answeredResult.explanation ? (
                            <p className="break-words text-body text-text-primary">
                              {answeredResult.explanation}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
              {result ? (
                <div
                  role="status"
                  className="grid min-w-0 gap-2 rounded-tile border border-border-subtle bg-surface-elevated p-3"
                >
                  <p className="break-words text-title font-bold text-text-primary">
                    自我檢核完成：答對 {result.correctCount} / {result.totalCount} 題（本結果不計入正式成績）
                  </p>
                  <p className="break-words text-body text-text-secondary">
                    {result.wrongQuestionIds.length > 0
                      ? '建議把答錯觀念一鍵收進錯題本，考前直接從科目與單元篩選複習。'
                      : '觀念掌握穩定！可把剩餘難題加入錯題本衝刺。'}
                  </p>
                  {result.wrongQuestionIds.length > 0 ? (
                    <div className="flex min-w-0 flex-wrap">
                      <AppButton
                        variant="secondary"
                        loading={importing}
                        disabled={imported}
                        onClick={() => void importErrors()}
                      >
                        {imported ? '已收進錯題本 ✓' : '把答錯題目一鍵收進我的錯題本'}
                      </AppButton>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="grid min-w-0 gap-1">
                  <div className="flex min-w-0 flex-wrap">
                    <AppButton
                      variant="primary"
                      role="student"
                      loading={submitting}
                      disabled={unanswered > 0}
                      aria-describedby={unanswered > 0 ? 'assessment-unanswered' : undefined}
                      onClick={() => void submitAnswers()}
                    >
                      送出自我評測
                    </AppButton>
                  </div>
                  {unanswered > 0 ? (
                    <p id="assessment-unanswered" className="text-meta text-text-secondary">
                      還有 {unanswered} 題沒有作答
                    </p>
                  ) : null}
                </div>
              )}
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}
