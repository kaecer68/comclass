import { Button, GlassPanel } from '@comclass/ui';
import type {
  PreClassSummary,
  ProjectedRoomState,
  ProjectedSubmission,
  WhiteboardDocumentsResponse,
} from '@comclass/contracts';
import { AppIcon } from '../AppIcon.js';
import { SESSION_STATUS_LABELS } from '../../lib/status-labels.js';
import { Share2 } from 'lucide-react';
import { ClassroomStageSlot } from './ClassroomStageSlot.js';
import { LeadWhiteboardMonitor } from './LeadWhiteboardMonitor.js';
import { QuizStatisticsPanel } from './QuizStatisticsPanel.js';

function orderedBlocks(state: ProjectedRoomState) {
  return [...state.blocksSummary].sort((left, right) => left.order - right.order);
}

function statusLabel(status: ProjectedRoomState['status']): string {
  const base = SESSION_STATUS_LABELS[status];
  return status === 'ended' ? `${base} · 唯讀` : base;
}

function PreClassRadar({ summary }: { summary: PreClassSummary }) {
  if (summary.blocks.length === 0) return null;
  return (
    <GlassPanel className="mt-3 rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">課前學情雷達</h2>
        <span className="text-sm text-text-secondary">
          {summary.submittedStudentCount}/{summary.studentCount} 位學生已作答
        </span>
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        {summary.blocks.map((block) => (
          <div key={block.blockId} className="rounded-2xl bg-surface-panel p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold">{block.title}</h3>
              <span className="text-sm text-text-secondary">{block.submittedCount} 份</span>
            </div>
            <div className="mt-2 grid gap-3">
              {block.questions.map((question) => (
                <div key={question.questionId}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">{question.prompt}</p>
                    <span className="text-xs text-text-secondary">
                      正確 {question.correctCount}/{question.responseCount}
                    </span>
                  </div>
                  {question.optionCounts ? (
                    <div className="mt-2 grid gap-1">
                      {question.optionCounts.map((option) => {
                        const percentage =
                          question.responseCount === 0
                            ? 0
                            : Math.round((option.count / question.responseCount) * 100);
                        return (
                          <div
                            key={`${question.questionId}-${option.index}`}
                            className="grid grid-cols-[minmax(5rem,1fr)_2fr_auto] items-center gap-2 text-sm"
                          >
                            <span className="truncate">{option.label}</span>
                            <div className="h-2 overflow-hidden rounded-full bg-surface-canvas">
                              <div
                                className="h-2 rounded-full bg-accent-primary"
                                style={{ width: `${percentage}%` }}
                              />
                            </div>
                            <span className="tabular-nums">{option.count}</span>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </GlassPanel>
  );
}

export function TeachingStagePanel({
  state,
  submissions,
  readOnly,
  isOnline,
  whiteboardToken,
  whiteboards,
  onReloadWhiteboards,
  onSendCommand,
  preClassSummary,
  hideTimeline = false,
}: {
  state: ProjectedRoomState;
  submissions: ProjectedSubmission[];
  readOnly: boolean;
  isOnline: boolean;
  whiteboardToken?: string;
  whiteboards: WhiteboardDocumentsResponse | null;
  onReloadWhiteboards?: () => void;
  onSendCommand: (type: string, payload: unknown) => void;
  preClassSummary: PreClassSummary | null;
  /** 一般教室統一三欄骨架已提供左欄時間軸時傳 true，避免雙時間軸。 */
  hideTimeline?: boolean;
}) {
  const blocks = orderedBlocks(state);
  const activeIndex = blocks.findIndex((block) => block.id === state.activeBlockId);
  const activeBlock = state.activeBlock;
  const activeSlotId = activeBlock?.type ?? 'empty';
  const stageSlots = [
    {
      id: 'presentation',
      content:
        activeBlock?.type === 'presentation' ? (
          <div className="mt-3 grid gap-2">
            {activeBlock.payload.slides.map((slide, index) => (
              <div key={slide.id ?? index} className="rounded-xl bg-surface-elevated p-3">
                <p className="text-lg font-semibold">{slide.title}</p>
                <p className="whitespace-pre-wrap text-text-secondary">{slide.markdown}</p>
              </div>
            ))}
          </div>
        ) : null,
    },
    {
      id: 'whiteboard',
      content:
        activeBlock?.type === 'whiteboard' ? (
          <div className="mt-4 rounded-2xl bg-surface-elevated p-3">
            {whiteboardToken ? (
              <LeadWhiteboardMonitor
                state={state}
                token={whiteboardToken}
                whiteboards={whiteboards}
                onSendCommand={onSendCommand}
                onReload={onReloadWhiteboards}
              />
            ) : (
              <p className="p-4 text-text-secondary">白板連線資訊遺失，請重新開課。</p>
            )}
          </div>
        ) : null,
    },
    {
      id: 'quiz',
      content:
        activeBlock?.type === 'quiz' ? (
          <div className="mt-3 grid gap-2">
            {activeBlock.payload.questions.map((question) => (
              <p key={question.id} className="rounded-xl bg-surface-elevated p-3">
                {question.prompt}
              </p>
            ))}
          </div>
        ) : null,
    },
    {
      id: 'empty',
      content: activeBlock ? null : <p className="mt-4 text-text-secondary">尚未選擇教學活動</p>,
    },
  ];

  const timelinePanel = (
    <GlassPanel className="rounded-2xl p-3">
      <h2 className="text-lg font-bold">教學時間軸</h2>
      {readOnly ? (
        <p className="mt-1 text-sm text-text-secondary">
          課後回放：可切換教學活動，作答與其他控制已停用。
        </p>
      ) : null}
      <div className="mt-2 grid gap-2">
        {blocks.map((block, index) => (
          <Button
            key={block.id}
            variant={index === activeIndex ? 'primary' : 'secondary'}
            className="justify-start text-left"
            aria-label={`${index + 1} ${block.title}`}
            onClick={() => onSendCommand('control.goto_block', { blockId: block.id })}
          >
            <span className="mr-2 rounded-full bg-surface-panel px-2 text-sm text-text-primary">
              {index + 1}
            </span>
            {block.title}
          </Button>
        ))}
      </div>
    </GlassPanel>
  );

  const contentPanel = (
    <GlassPanel className="rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-bold">目前內容</h2>
            <span className="rounded-full bg-accent-live px-3 py-1 text-sm font-bold text-on-accent">
              {state.observerCount > 0 ? `觀課 ${state.observerCount} 人` : statusLabel(state.status)}
            </span>
          </div>

          {activeBlock ? (
            <div className="mt-3 rounded-2xl bg-surface-panel p-4">
              <h3 className="text-2xl font-bold">{activeBlock.title}</h3>
              <ClassroomStageSlot activeId={activeSlotId} slots={stageSlots} />
            </div>
          ) : (
            <ClassroomStageSlot activeId="empty" slots={stageSlots} />
          )}

          {activeBlock?.type === 'quiz' ? (
            <QuizStatisticsPanel block={activeBlock} submissions={submissions} />
          ) : null}

          <div className="mt-4">
            <h3 className="font-bold">作答與作品</h3>
            <div className="mt-2 grid gap-2">
              {submissions.length === 0 ? (
                <p className="text-text-secondary">尚未收到作答</p>
              ) : null}
              {submissions.map((submission) => (
                <div
                  key={submission.submissionId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-elevated p-3"
                >
                  <span className="font-semibold">{submission.authorLabel}</span>
                  <code className="text-sm text-text-secondary">
                    {JSON.stringify(submission.answers)}
                  </code>
                  <Button
                    variant="secondary"
                    disabled={readOnly}
                    onClick={() =>
                      onSendCommand('control.spotlight', {
                        submissionId: submission.submissionId,
                      })
                    }
                  >
                    <AppIcon icon={Share2} />
                    匿名投影分享
                  </Button>
                </div>
              ))}
            </div>
          </div>
          <h2 className="mt-5 text-lg font-bold">教師備註</h2>
          <p className="mt-2 whitespace-pre-wrap rounded-xl bg-surface-panel p-3 text-text-secondary">
            {activeBlock?.teacherOnlyNotes ?? '此教學活動沒有教師備註'}
          </p>
        </GlassPanel>
  );

  return (
    <div className="grid gap-3">
      {preClassSummary ? <PreClassRadar summary={preClassSummary} /> : null}
      {hideTimeline ? (
        contentPanel
      ) : (
        <div
          className={
            isOnline
              ? 'grid gap-3'
              : 'grid gap-3 lg:grid-cols-[minmax(0,20fr)_minmax(0,55fr)]'
          }
        >
          {timelinePanel}
          {contentPanel}
        </div>
      )}
    </div>
  );
}
