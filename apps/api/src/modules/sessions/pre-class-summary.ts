import type {
  LessonBlock,
  PreClassBlockSummary,
  PreClassSummary,
  SessionStatus,
} from '@comclass/contracts';

interface ParticipantRow {
  id: string;
  nodeRole: string;
}

interface SubmissionRow {
  blockId: string;
  participantId: string;
  answersJson: Record<string, unknown>;
}

export function summarizePreClass(input: {
  sessionId: string;
  status: SessionStatus;
  blocks: LessonBlock[];
  participants: ParticipantRow[];
  submissions: SubmissionRow[];
}): PreClassSummary {
  const studentIds = new Set(
    input.participants
      .filter((participant) => participant.nodeRole === 'student')
      .map((participant) => participant.id),
  );
  const preClassQuizBlocks = input.blocks.filter(
    (block) => block.phase === 'pre_class' && block.type === 'quiz',
  );
  const blockIds = new Set(preClassQuizBlocks.map((block) => block.id));
  const relevantSubmissions = input.submissions.filter((submission) =>
    blockIds.has(submission.blockId),
  );
  const submittedStudentIds = new Set(
    relevantSubmissions.map((submission) => submission.participantId),
  );

  const blocks: PreClassBlockSummary[] = preClassQuizBlocks.map((block) => {
    if (block.type !== 'quiz') {
      return { blockId: block.id, title: block.title, submittedCount: 0, questions: [] };
    }
    const blockSubmissions = relevantSubmissions.filter(
      (submission) => submission.blockId === block.id,
    );
    const blockStudents = new Set(
      blockSubmissions.map((submission) => submission.participantId),
    );
    const questions = block.payload.questions.map((question) => {
      const values = blockSubmissions
        .map((submission) => submission.answersJson[question.id])
        .filter((value) => value !== undefined && value !== null);
      if (question.kind === 'short_text') {
        const accepted = new Set(
          (question.acceptedAnswers ?? []).map((answer) => answer.trim()),
        );
        return {
          questionId: question.id,
          prompt: question.prompt,
          kind: question.kind,
          responseCount: values.length,
          correctCount: values.filter(
            (value) => typeof value === 'string' && accepted.has(value.trim()),
          ).length,
        };
      }
      const correct =
        question.kind === 'single_choice'
          ? new Set([question.correctIndex])
          : new Set(question.correctIndexes ?? []);
      const optionCounts = question.options.map((label, index) => ({
        index,
        label,
        count: values.filter((value) =>
          question.kind === 'single_choice'
            ? value === index
            : Array.isArray(value) && value.includes(index),
        ).length,
      }));
      return {
        questionId: question.id,
        prompt: question.prompt,
        kind: question.kind,
        responseCount: values.length,
        correctCount: values.filter((value) =>
          question.kind === 'single_choice'
            ? correct.has(value as number)
            : Array.isArray(value) &&
              value.length === correct.size &&
              value.every((item) => correct.has(item as number)),
        ).length,
        optionCounts,
      };
    });
    return {
      blockId: block.id,
      title: block.title,
      submittedCount: blockStudents.size,
      questions,
    };
  });

  return {
    sessionId: input.sessionId,
    status: input.status,
    studentCount: studentIds.size,
    submittedStudentCount: submittedStudentIds.size,
    blocks,
  };
}
