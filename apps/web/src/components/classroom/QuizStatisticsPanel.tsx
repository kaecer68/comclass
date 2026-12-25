import type { ProjectedLessonBlock, ProjectedSubmission } from '@comclass/contracts';

type ProjectedQuizBlock = Extract<ProjectedLessonBlock, { type: 'quiz' }>;

export function QuizStatisticsPanel({
  block,
  submissions,
}: {
  block: ProjectedQuizBlock;
  submissions: ProjectedSubmission[];
}) {
  const blockSubmissions = submissions.filter(
    (submission) => submission.blockId === block.id,
  );
  const total = blockSubmissions.length;

  return (
    <section aria-label="測驗統計" className="mt-4 rounded-2xl bg-surface-panel p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold">測驗統計</h3>
        <span className="text-sm text-text-secondary">{total} 份作答</span>
      </div>
      <div className="mt-3 grid gap-4">
        {block.payload.questions.map((question) => {
          if (question.kind === 'short_text') {
            const answers = blockSubmissions
              .map((submission) => submission.answers[question.id])
              .filter((value): value is string => typeof value === 'string' && value.length > 0);
            return (
              <div key={question.id}>
                <p className="font-semibold">{question.prompt}</p>
                <p className="mt-1 text-sm text-text-secondary">{answers.length} 份簡答</p>
                {answers.slice(0, 3).map((answer, index) => (
                  <p
                    key={`${question.id}-${index}`}
                    className="mt-1 rounded-lg bg-surface-elevated px-3 py-2 text-sm"
                  >
                    {answer}
                  </p>
                ))}
              </div>
            );
          }

          return (
            <div key={question.id}>
              <p className="font-semibold">{question.prompt}</p>
              <div className="mt-2 grid gap-2">
                {question.options.map((option, index) => {
                  const count = blockSubmissions.filter((submission) => {
                    const value = submission.answers[question.id];
                    return question.kind === 'multi_choice'
                      ? Array.isArray(value) && value.includes(index)
                      : value === index;
                  }).length;
                  const percentage = total === 0 ? 0 : Math.round((count / total) * 100);
                  return (
                    <div
                      key={`${question.id}-${index}`}
                      aria-label={`${option} ${count} 票`}
                      className="grid grid-cols-[minmax(6rem,1fr)_2fr_auto] items-center gap-2 text-sm"
                    >
                      <span className="truncate">{option}</span>
                      <div className="h-3 overflow-hidden rounded-full bg-surface-canvas">
                        <div
                          className="h-3 rounded-full bg-accent-primary"
                          style={{ width: `${percentage}%` }}
                        />
                      </div>
                      <span className="tabular-nums">{count} 票</span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
