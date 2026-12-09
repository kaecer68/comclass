import { z } from 'zod';

export const LessonPhaseSchema = z.enum(['pre_class', 'in_class', 'post_class']);
export const LessonBlockTypeSchema = z.enum([
  'presentation',
  'media_intro',
  'inquiry_task',
  'whiteboard',
  'field_mission',
  'quiz',
  'external_embed',
  'reflection',
]);

const blockBase = {
  id: z.string().min(1),
  phase: LessonPhaseSchema,
  order: z.number().int().nonnegative(),
  title: z.string().min(1),
  durationMinutes: z.number().positive().optional(),
  curriculumCodes: z.array(z.string()).default([]),
  teacherOnlyNotes: z.string().optional(),
};

const PresentationSlideSchema = z.object({
  id: z.string().min(1).optional(),
  title: z.string().min(1),
  markdown: z.string(),
  mediaAssetId: z.string().min(1).optional(),
});

const PresentationBlockSchema = z.object({
  ...blockBase,
  type: z.literal('presentation'),
  payload: z.object({
    slides: z.array(PresentationSlideSchema),
    speakerNotes: z.string().optional(),
  }),
});

const MediaIntroBlockSchema = z.object({
  ...blockBase,
  type: z.literal('media_intro'),
  payload: z.object({
    mediaUrl: z.string().url().optional(),
    assetId: z.string().min(1).optional(),
    provider: z.enum(['youtube', 'upload']),
    checkpoints: z
      .array(z.object({ atSeconds: z.number().nonnegative(), label: z.string().min(1) }))
      .default([]),
  }),
});

const InquiryTaskBlockSchema = z.object({
  ...blockBase,
  type: z.literal('inquiry_task'),
  payload: z.object({
    prompt: z.string().min(1),
    tiers: z.object({
      scaffold: z.string().min(1),
      standard: z.string().min(1),
      challenge: z.string().min(1),
    }),
    rubricId: z.string().min(1).optional(),
  }),
});

const WhiteboardBlockSchema = z.object({
  ...blockBase,
  type: z.literal('whiteboard'),
  payload: z.object({
    templateAssetId: z.string().min(1).optional(),
    mode: z.enum(['class', 'group', 'individual']),
  }),
});

const FieldMissionBlockSchema = z.object({
  ...blockBase,
  type: z.literal('field_mission'),
  payload: z.object({
    instructions: z.string().min(1),
    requireGps: z.boolean().default(false),
    allowedMedia: z.array(z.enum(['image', 'video', 'audio'])).min(1),
  }),
});

const QuizQuestionSchema = z.discriminatedUnion('kind', [
  z.object({
    id: z.string().min(1),
    kind: z.literal('single_choice'),
    prompt: z.string().min(1),
    options: z.array(z.string().min(1)).min(2),
    correctIndex: z.number().int().nonnegative(),
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal('multi_choice'),
    prompt: z.string().min(1),
    options: z.array(z.string().min(1)).min(2),
    correctIndexes: z.array(z.number().int().nonnegative()).min(1),
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal('short_text'),
    prompt: z.string().min(1),
    acceptedAnswers: z.array(z.string().min(1)).optional(),
  }),
]);

const QuizBlockSchema = z.object({
  ...blockBase,
  type: z.literal('quiz'),
  payload: z.object({
    showResultAfterSubmit: z.boolean().default(false),
    questions: z.array(QuizQuestionSchema).min(1),
  }),
});

const externalHttpsUrl = z
  .string()
  .url()
  .refine((value) => value.startsWith('https://'), '外部嵌入網址必須使用 HTTPS');

const ExternalEmbedBlockSchema = z.object({
  ...blockBase,
  type: z.literal('external_embed'),
  payload: z.object({
    url: externalHttpsUrl,
    fallbackLink: externalHttpsUrl.optional(),
  }),
});

const ReflectionBlockSchema = z.object({
  ...blockBase,
  type: z.literal('reflection'),
  payload: z.object({
    prompts: z.array(z.string().min(1)).min(1),
    aiSocraticEnabled: z.boolean().default(false),
    includeInPortfolio: z.boolean().default(true),
  }),
});

export const LessonBlockSchema = z.discriminatedUnion('type', [
  PresentationBlockSchema,
  MediaIntroBlockSchema,
  InquiryTaskBlockSchema,
  WhiteboardBlockSchema,
  FieldMissionBlockSchema,
  QuizBlockSchema,
  ExternalEmbedBlockSchema,
  ReflectionBlockSchema,
]);

export const LessonASTSchema = z.object({
  schemaVersion: z.literal(1),
  blocks: z.array(LessonBlockSchema),
});

export type LessonPhase = z.infer<typeof LessonPhaseSchema>;
export type LessonBlockType = z.infer<typeof LessonBlockTypeSchema>;
export type LessonBlock = z.infer<typeof LessonBlockSchema>;
export type QuizBlock = Extract<LessonBlock, { type: 'quiz' }>;
export type LessonAST = z.infer<typeof LessonASTSchema>;

const ProjectedQuizQuestionSchema = z.discriminatedUnion('kind', [
  z.object({
    id: z.string().min(1),
    kind: z.literal('single_choice'),
    prompt: z.string().min(1),
    options: z.array(z.string().min(1)).min(2),
  }).passthrough(),
  z.object({
    id: z.string().min(1),
    kind: z.literal('multi_choice'),
    prompt: z.string().min(1),
    options: z.array(z.string().min(1)).min(2),
  }).passthrough(),
  z.object({
    id: z.string().min(1),
    kind: z.literal('short_text'),
    prompt: z.string().min(1),
  }).passthrough(),
]);

const ProjectedQuizBlockSchema = QuizBlockSchema.extend({
  payload: z.object({
    showResultAfterSubmit: z.boolean().default(false),
    questions: z.array(ProjectedQuizQuestionSchema).min(1),
  }),
});

export const ProjectedLessonBlockSchema = z.discriminatedUnion('type', [
  PresentationBlockSchema,
  MediaIntroBlockSchema,
  InquiryTaskBlockSchema,
  WhiteboardBlockSchema,
  FieldMissionBlockSchema,
  ProjectedQuizBlockSchema,
  ExternalEmbedBlockSchema,
  ReflectionBlockSchema,
]);

export type ProjectedLessonBlock = z.infer<typeof ProjectedLessonBlockSchema>;
