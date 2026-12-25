import { z } from 'zod';

export const ApiErrorCodeSchema = z.enum([
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION_ERROR',
  'CONFLICT',
  'RATE_LIMITED',
  'PAIRING_EXPIRED',
  'INTERNAL_ERROR',
  'AI_BYOK_UNAVAILABLE',
  'AI_TUTOR_NOT_ACTIVE',
  'AI_TUTOR_DISABLED',
  'AI_MODEL_UNAVAILABLE',
  'AI_UNAVAILABLE',
  'RECORDING_UNAVAILABLE',
  /** 私有平台控制面不可達（ADR-026 P3）：准入類決策 fail-closed 回 503。 */
  'SERVICE_UNAVAILABLE',
]);

export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorBodySchema = z.object({
  code: ApiErrorCodeSchema,
  message: z.string(),
  details: z.unknown().optional(),
  requestId: z.string(),
});

export const ApiErrorSchema = z.object({
  error: ApiErrorBodySchema,
});

export type ApiError = z.infer<typeof ApiErrorSchema>;
export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;

export function createApiError(
  code: ApiErrorCode,
  message: string,
  requestId: string,
  details?: unknown,
): ApiError {
  return { error: { code, message, requestId, ...(details === undefined ? {} : { details }) } };
}
