import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useToast } from '@comclass/ui';
import type { SelfAssessmentPhase, TeacherSelfAssessment } from '@comclass/contracts';
import { apiClient, getErrorMessage } from '../../lib/api-client.js';
import { ASSESSMENT_PHASE_LABELS } from '../../lib/learning-blocks-labels.js';
import { AppIcon } from '../AppIcon.js';
import { AppButton } from '../ui/AppButton.js';
import { Modal } from '../ui/Modal.js';
import { cx } from '../ui/cx.js';

const INPUT_CLASS =
  'min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary';

interface QuestionDraft {
  conceptTag: string;
  stem: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

function emptyQuestion(): QuestionDraft {
  return { conceptTag: '', stem: '', options: ['', ''], correctIndex: 0, explanation: '' };
}

export function SelfAssessmentEditorModal({
  open,
  onClose,
  courseId,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  courseId: string;
  onCreated: (assessment: TeacherSelfAssessment) => void;
}) {
  const toast = useToast();
  const [subject, setSubject] = useState('');
  const [unitName, setUnitName] = useState('');
  const [title, setTitle] = useState('');
  const [phase, setPhase] = useState<SelfAssessmentPhase>('post');
  const [questions, setQuestions] = useState<QuestionDraft[]>([emptyQuestion()]);
  const [pendingRemove, setPendingRemove] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSubject('');
    setUnitName('');
    setTitle('');
    setPhase('post');
    setQuestions([emptyQuestion()]);
    setPendingRemove(null);
    setError(null);
    setBusy(false);
  }, [open]);

  function updateQuestion(index: number, patch: Partial<QuestionDraft>) {
    setQuestions((current) =>
      current.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  }

  function updateOption(qIndex: number, oIndex: number, value: string) {
    setQuestions((current) =>
      current.map((item, i) =>
        i === qIndex
          ? { ...item, options: item.options.map((opt, j) => (j === oIndex ? value : opt)) }
          : item,
      ),
    );
  }

  async function submit() {
    setError(null);
    if (!subject.trim()) return setError('請填寫科目');
    if (!unitName.trim()) return setError('請填寫單元');
    if (!title.trim()) return setError('請填寫標題');
    for (let i = 0; i < questions.length; i += 1) {
      const q = questions[i]!;
      if (!q.stem.trim()) return setError(`請填寫第 ${i + 1} 題題幹`);
      if (q.options.some((opt) => !opt.trim())) return setError(`請填寫第 ${i + 1} 題所有選項`);
      if (!q.conceptTag.trim()) return setError(`請填寫第 ${i + 1} 題概念標籤`);
      if (q.correctIndex < 0 || q.correctIndex >= q.options.length) {
        return setError(`請設定第 ${i + 1} 題正解`);
      }
    }
    setBusy(true);
    try {
      const created = await apiClient.createSelfAssessment(courseId, {
        subject: subject.trim(),
        unitName: unitName.trim(),
        title: title.trim(),
        phase,
        isPublished: true,
        questions: questions.map((q) => ({
          conceptTag: q.conceptTag.trim(),
          stem: q.stem.trim(),
          options: q.options.map((opt) => opt.trim()),
          correctIndex: q.correctIndex,
          explanation: q.explanation.trim(),
        })),
      });
      toast.show({ title: '已建立自我評測，學生作答後才會出現匿名熱點', variant: 'success' });
      onCreated(created);
      onClose();
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="新增概念自我評測"
      description="建立題組後，學生作答即可看到班級匿名概念熱點。"
      wide
      footer={
        <div className="flex min-w-0 flex-wrap gap-2">
          <AppButton variant="primary" role="teacher" loading={busy} onClick={() => void submit()}>
            建立自我評測
          </AppButton>
          <AppButton variant="ghost" disabled={busy} onClick={onClose}>
            取消
          </AppButton>
        </div>
      }
    >
      <div className="grid min-w-0 gap-4">
        {error ? (
          <p id="assessment-editor-error" role="alert" className="break-words text-body font-semibold text-text-primary">
            {error}
          </p>
        ) : null}
        <div className="grid min-w-0 gap-3 min-[900px]:grid-cols-2">
          <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
            科目（必填）
            <input className={INPUT_CLASS} value={subject} onChange={(event) => setSubject(event.target.value)} />
          </label>
          <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
            單元（必填）
            <input className={INPUT_CLASS} value={unitName} onChange={(event) => setUnitName(event.target.value)} />
          </label>
        </div>
        <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
          標題（必填）
          <input className={INPUT_CLASS} value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <div role="radiogroup" aria-label="評測階段" className="flex min-w-0 flex-wrap gap-2">
          {(Object.keys(ASSESSMENT_PHASE_LABELS) as SelfAssessmentPhase[]).map((key) => {
            const active = phase === key;
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setPhase(key)}
                className={cx(
                  'inline-flex min-h-12 min-w-12 items-center rounded-full border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                  active && 'border-role-teacher bg-surface-elevated font-bold text-role-teacher-strong',
                )}
              >
                {ASSESSMENT_PHASE_LABELS[key]}
              </button>
            );
          })}
        </div>

        <ol className="grid min-w-0 gap-3">
          {questions.map((question, qIndex) => {
            const n = qIndex + 1;
            return (
              <li
                key={qIndex}
                className="grid min-w-0 gap-2 rounded-tile border border-border-subtle bg-surface-panel p-3"
              >
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <p className="text-title font-bold text-text-primary">第 {n} 題</p>
                  <AppButton
                    variant="ghost"
                    iconOnly
                    aria-label={`移除第 ${n} 題`}
                    disabled={questions.length <= 1}
                    onClick={() => setPendingRemove(qIndex)}
                    icon={<AppIcon icon={Trash2} />}
                  />
                </div>
                {pendingRemove === qIndex ? (
                  <div role="group" aria-label="移除題目確認" className="flex flex-wrap items-center gap-2">
                    <p className="text-body text-text-primary">確定要移除第 {n} 題嗎？</p>
                    <AppButton
                      variant="danger"
                      onClick={() => {
                        setQuestions((current) => current.filter((_, i) => i !== qIndex));
                        setPendingRemove(null);
                      }}
                    >
                      確認移除
                    </AppButton>
                    <AppButton variant="ghost" onClick={() => setPendingRemove(null)}>
                      取消
                    </AppButton>
                  </div>
                ) : null}
                <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
                  題幹（必填）
                  <textarea
                    rows={2}
                    className={INPUT_CLASS}
                    value={question.stem}
                    onChange={(event) => updateQuestion(qIndex, { stem: event.target.value })}
                  />
                </label>
                <div className="grid min-w-0 gap-2">
                  {question.options.map((option, oIndex) => (
                    <div key={oIndex} className="flex min-w-0 flex-wrap items-center gap-2">
                      <label className="grid min-w-0 flex-1 gap-1 text-title font-semibold text-text-primary">
                        選項 {oIndex + 1}（必填）
                        <input
                          className={INPUT_CLASS}
                          value={option}
                          onChange={(event) => updateOption(qIndex, oIndex, event.target.value)}
                        />
                      </label>
                      <label className="flex min-h-12 min-w-12 shrink-0 items-center gap-1 text-body font-semibold text-text-primary">
                        <input
                          type="radio"
                          name={`correct-${qIndex}`}
                          className="h-5 w-5"
                          aria-label={`第 ${n} 題正解（選項 ${oIndex + 1}）`}
                          checked={question.correctIndex === oIndex}
                          onChange={() => updateQuestion(qIndex, { correctIndex: oIndex })}
                        />
                        正解
                      </label>
                      {question.options.length > 2 ? (
                        <AppButton
                          variant="ghost"
                          iconOnly
                          aria-label={`移除第 ${n} 題選項 ${oIndex + 1}`}
                          onClick={() =>
                            updateQuestion(qIndex, {
                              options: question.options.filter((_, j) => j !== oIndex),
                              correctIndex:
                                question.correctIndex >= oIndex && question.correctIndex > 0
                                  ? question.correctIndex - 1
                                  : question.correctIndex,
                            })
                          }
                          icon={<AppIcon icon={Trash2} />}
                        />
                      ) : null}
                    </div>
                  ))}
                  {question.options.length < 4 ? (
                    <div className="flex min-w-0 flex-wrap">
                      <AppButton
                        variant="outline"
                        icon={<AppIcon icon={Plus} />}
                        onClick={() =>
                          updateQuestion(qIndex, { options: [...question.options, ''] })
                        }
                      >
                        新增選項
                      </AppButton>
                    </div>
                  ) : null}
                </div>
                <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
                  概念標籤（必填）
                  <input
                    className={INPUT_CLASS}
                    value={question.conceptTag}
                    onChange={(event) => updateQuestion(qIndex, { conceptTag: event.target.value })}
                  />
                  <span className="text-meta font-normal text-text-secondary">
                    概念標籤會用來彙整班級匿名熱點
                  </span>
                </label>
                <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
                  詳解（選填）
                  <textarea
                    rows={2}
                    className={INPUT_CLASS}
                    value={question.explanation}
                    onChange={(event) => updateQuestion(qIndex, { explanation: event.target.value })}
                  />
                </label>
              </li>
            );
          })}
        </ol>
        <div className="flex min-w-0 flex-wrap">
          <AppButton
            variant="outline"
            icon={<AppIcon icon={Plus} />}
            onClick={() => setQuestions((current) => [...current, emptyQuestion()])}
          >
            ＋ 新增題目
          </AppButton>
        </div>
      </div>
    </Modal>
  );
}
