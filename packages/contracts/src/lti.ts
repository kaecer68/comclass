import { z } from 'zod';

export const LtiLaunchModeSchema = z.enum(['new_tab', 'iframe']);
export type LtiLaunchMode = z.infer<typeof LtiLaunchModeSchema>;

export const LtiPlatformSchema = z.object({
  id: z.string().uuid(),
  orgId: z.string().uuid(),
  name: z.string().min(1),
  issuer: z.string().url(),
  clientId: z.string().min(1),
  deploymentId: z.string().min(1),
  authLoginUrl: z.string().url(),
  authTokenUrl: z.string().url(),
  keysetUrl: z.string().url(),
  defaultLaunchMode: LtiLaunchModeSchema,
  enabled: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type LtiPlatform = z.infer<typeof LtiPlatformSchema>;

export const CreateLtiPlatformSchema = z.object({
  name: z.string().trim().min(1).max(120),
  issuer: z.string().url(),
  clientId: z.string().trim().min(1),
  deploymentId: z.string().trim().min(1),
  authLoginUrl: z.string().url(),
  authTokenUrl: z.string().url(),
  keysetUrl: z.string().url(),
  defaultLaunchMode: LtiLaunchModeSchema.default('new_tab'),
  enabled: z.boolean().default(true),
});
export type CreateLtiPlatformInput = z.infer<typeof CreateLtiPlatformSchema>;

export const UpdateLtiPlatformSchema = CreateLtiPlatformSchema.partial();
export type UpdateLtiPlatformInput = z.infer<typeof UpdateLtiPlatformSchema>;

export const LtiToolKeySchema = z.object({
  id: z.string().uuid(),
  orgId: z.string().uuid(),
  kid: z.string().min(1),
  alg: z.literal('RS256'),
  publicJwk: z.record(z.string(), z.unknown()),
  status: z.enum(['active', 'next', 'retired']),
  rotatedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type LtiToolKey = z.infer<typeof LtiToolKeySchema>;

export const LtiLoginInitiationSchema = z.object({
  iss: z.string().url(),
  login_hint: z.string().min(1),
  target_link_uri: z.string().url(),
  client_id: z.string().min(1),
  deployment_id: z.string().optional(),
  lti_message_hint: z.string().optional(),
  storage_mode: z.enum(['post_message', 'top_level']).optional(),
});
export type LtiLoginInitiationInput = z.infer<typeof LtiLoginInitiationSchema>;

export const LtiLaunchBodySchema = z.object({
  id_token: z.string().min(1),
  state: z.string().min(1),
});
export type LtiLaunchBody = z.infer<typeof LtiLaunchBodySchema>;

export const LtiLaunchResponseSchema = z.object({
  ticket: z.string().min(1),
  targetLinkUri: z.string().min(1),
  deepLinking: z.boolean(),
  storageMode: z.enum(['post_message', 'top_level']),
  platformId: z.string().uuid(),
  resourceLinkId: z.string().uuid().nullable(),
  userId: z.string().uuid(),
  deepLinkReturnUrl: z.string().url().optional(),
  deepLinkData: z.string().optional(),
});
export type LtiLaunchResponse = z.infer<typeof LtiLaunchResponseSchema>;

export const LtiTicketExchangeSchema = z.object({ ticket: z.string().min(1) });
export type LtiTicketExchangeInput = z.infer<typeof LtiTicketExchangeSchema>;

export const LtiTicketExchangeResponseSchema = z.object({
  token: z.string().min(1),
  user: z.object({
    id: z.string().uuid(),
    orgId: z.string().uuid(),
    email: z.string(),
    displayName: z.string(),
    role: z.string(),
  }),
});
export type LtiTicketExchangeResponse = z.infer<typeof LtiTicketExchangeResponseSchema>;

export const LtiDeepLinkingSelectedItemSchema = z.object({
  lessonId: z.string().uuid().optional(),
  assignmentId: z.string().uuid().optional(),
  title: z.string().min(1),
  url: z.string().url().optional(),
});
export const LtiDeepLinkingResponseRequestSchema = z.object({
  platformId: z.string().uuid(),
  returnUrl: z.string().url(),
  data: z.string().optional(),
  selectedItems: z.array(LtiDeepLinkingSelectedItemSchema).min(1),
});
export type LtiDeepLinkingResponseRequest = z.infer<typeof LtiDeepLinkingResponseRequestSchema>;

export const LtiAgsSyncSchema = z.object({
  resourceLinkId: z.string().uuid(),
  assignmentId: z.string().uuid().optional(),
  userId: z.string().uuid().optional(),
});
export type LtiAgsSyncInput = z.infer<typeof LtiAgsSyncSchema>;

export const LtiNrpsRequestSchema = z.object({
  resourceLinkId: z.string().uuid(),
  courseId: z.string().uuid().optional(),
});
export type LtiNrpsRequest = z.infer<typeof LtiNrpsRequestSchema>;
