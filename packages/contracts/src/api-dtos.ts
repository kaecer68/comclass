import { z } from 'zod';
import { LessonASTSchema } from './lesson-ast.js';
import { NodeRoleSchema, SessionStatusSchema } from './ws-protocol.js';

export const ContentLicenseSchema = z.enum([
  'cc_by',
  'cc_by_sa',
  'cc_by_nc_sa',
  'all_rights_reserved',
]);

export const LessonVisibilitySchema = z.enum(['private', 'org_plc', 'public']);
export const UserRoleSchema = z.enum([
  'super_admin',
  'org_admin',
  'teacher',
  'student',
  'parent',
]);

export const EmailSchema = z.string().email();
export const OrgSlugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, '機構代號僅允許小寫英數與連字號');

export const RegisterSchema = z.object({
  orgName: z.string().min(1),
  orgSlug: OrgSlugSchema,
  email: EmailSchema,
  password: z.string().min(8),
  displayName: z.string().min(1),
});

export const LoginSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1),
});

export const AuthUserSchema = z.object({
  id: z.string().min(1),
  orgId: z.string().min(1),
  email: EmailSchema,
  displayName: z.string().min(1),
  role: UserRoleSchema,
});

export const AuthResponseSchema = z.object({
  token: z.string().min(1),
  user: AuthUserSchema,
});

export const CreateLessonSchema = z.object({
  title: z.string().trim().min(1),
  subject: z.string().min(1),
  gradeBand: z.string().min(1),
  visibility: LessonVisibilitySchema.default('private'),
  contentLicense: ContentLicenseSchema.default('cc_by_sa'),
  ast: LessonASTSchema,
});

export const UpdateLessonSchema = CreateLessonSchema.partial();

export const LessonSchema = z.object({
  id: z.string().min(1),
  orgId: z.string().min(1),
  authorId: z.string().min(1),
  title: z.string().min(1),
  subject: z.string().min(1),
  gradeBand: z.string().min(1),
  visibility: LessonVisibilitySchema,
  contentLicense: ContentLicenseSchema,
  version: z.number().int().positive(),
  ast: LessonASTSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const CreateSessionSchema = z.object({
  lessonId: z.string().min(1),
});

export const PairProjectorSchema = z.object({
  pairingCode: z.string().regex(/^[0-9]{6}$/, '配對碼必須是 6 位數字'),
});

export const JoinSessionSchema = z.object({
  joinCode: z.string().regex(/^[A-Z0-9]{6}$/, '進班碼必須是 6 位大寫英數'),
  displayName: z.string().trim().min(1).max(40).optional(),
  inPhysicalRoom: z.boolean().default(true),
});

export const SessionCreationResponseSchema = z.object({
  sessionId: z.string().min(1),
  joinCode: z.string().regex(/^[A-Z0-9]{6}$/),
  pairingCode: z.string().regex(/^[0-9]{6}$/),
  wsToken: z.string().min(1),
  participantId: z.string().min(1),
});

export const PairProjectorResponseSchema = z.object({
  sessionId: z.string().min(1),
  participantId: z.string().min(1),
  nodeRole: NodeRoleSchema,
  wsToken: z.string().min(1),
});

export const JoinSessionResponseSchema = z.object({
  sessionId: z.string().min(1),
  participantId: z.string().min(1),
  nodeRole: NodeRoleSchema,
  anonAlias: z.string().min(1),
  wsToken: z.string().min(1),
});

export const SessionSummarySchema = z.object({
  id: z.string().min(1),
  lessonId: z.string().min(1),
  status: SessionStatusSchema,
  joinCode: z.string().min(1),
  activeBlockId: z.string().min(1).nullable(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
});

export type RegisterInput = z.infer<typeof RegisterSchema>;
export type LoginInput = z.infer<typeof LoginSchema>;
export type AuthResponse = z.infer<typeof AuthResponseSchema>;
export type ContentLicense = z.infer<typeof ContentLicenseSchema>;
export type CreateLessonInput = z.infer<typeof CreateLessonSchema>;
export type UpdateLessonInput = z.infer<typeof UpdateLessonSchema>;
export type CreateSessionInput = z.infer<typeof CreateSessionSchema>;
export type PairProjectorInput = z.infer<typeof PairProjectorSchema>;
export type JoinSessionInput = z.infer<typeof JoinSessionSchema>;
export type SessionCreationResponse = z.infer<typeof SessionCreationResponseSchema>;
export type PairProjectorResponse = z.infer<typeof PairProjectorResponseSchema>;
export type JoinSessionResponse = z.infer<typeof JoinSessionResponseSchema>;
