import { z } from 'zod';

export const OneRosterImportSchema = z.object({
  zipBase64: z.string().optional(),
  files: z
    .object({
      users: z.string().optional(),
      classes: z.string().optional(),
      enrollments: z.string().optional(),
    })
    .optional(),
  defaultSubject: z.string().trim().min(1).default('綜合'),
  defaultGradeBand: z.string().trim().min(1).default('國中'),
  defaultAcademicTerm: z.string().trim().min(1).default('2026-1'),
});
export type OneRosterImportInput = z.infer<typeof OneRosterImportSchema>;

export const OneRosterPreviewResponseSchema = z.object({
  users: z.number().int().nonnegative(),
  classes: z.number().int().nonnegative(),
  enrollments: z.number().int().nonnegative(),
  warnings: z.array(z.object({ file: z.string(), row: z.number().int(), message: z.string() })),
  estimatedNewUsers: z.number().int().nonnegative(),
  estimatedUpdatedUsers: z.number().int().nonnegative(),
  estimatedNewCourses: z.number().int().nonnegative(),
  estimatedNewEnrollments: z.number().int().nonnegative(),
});
export type OneRosterPreviewResponse = z.infer<typeof OneRosterPreviewResponseSchema>;

export const OneRosterApplyResponseSchema = OneRosterPreviewResponseSchema.extend({
  createdUsers: z.number().int().nonnegative(),
  updatedUsers: z.number().int().nonnegative(),
  createdCourses: z.number().int().nonnegative(),
  createdEnrollments: z.number().int().nonnegative(),
});
export type OneRosterApplyResponse = z.infer<typeof OneRosterApplyResponseSchema>;
