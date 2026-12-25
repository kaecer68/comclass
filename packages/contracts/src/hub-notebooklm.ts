import { z } from 'zod';

export const HubNotebookLmExportSchema = z.object({
  resourceId: z.string().uuid(),
  title: z.string(),
  markdown: z.string(),
  referenceLinks: z.array(z.string()),
  generatedAt: z.string(),
});
export type HubNotebookLmExport = z.infer<typeof HubNotebookLmExportSchema>;

export const HubFlashcardCsvImportSchema = z.object({
  csv: z.string().optional(),
  content: z.string().optional(),
});
export type HubFlashcardCsvImportInput = z.infer<typeof HubFlashcardCsvImportSchema>;

export const HubFlashcardSchema = z.object({
  front: z.string(),
  back: z.string(),
});

export const HubParseTextSchema = z.object({
  text: z.string().trim().min(1),
  title: z.string().optional(),
});
export type HubParseTextInput = z.infer<typeof HubParseTextSchema>;

export const HubMediaInitSchema = z.object({
  versionId: z.string().uuid().optional(),
  resourceId: z.string().uuid().optional(),
  assetType: z.enum(['vod_hls', 'caption_vtt', 'audio_overview', 'mindmap_image']),
  filename: z.string().min(1),
  contentType: z.string().min(1),
  sizeBytes: z.number().int().positive().optional(),
  studentReleaseVerified: z.boolean().default(false),
});
export type HubMediaInitInput = z.infer<typeof HubMediaInitSchema>;

export const HubMediaFinalizeSchema = z.object({
  assetId: z.string().uuid(),
  originalKey: z.string().optional(),
});

export const HubMediaAssetSchema = z.object({
  id: z.string().uuid(),
  versionId: z.string().uuid(),
  assetType: z.string(),
  originalKey: z.string().nullable(),
  cleanKey: z.string().nullable(),
  scanStatus: z.enum(['pending', 'scanning', 'ready', 'quarantined', 'failed']),
  exifStripped: z.boolean(),
  studentReleaseVerified: z.boolean(),
  deletedAt: z.string().nullable().optional(),
});

export interface ExternalAiNotebookAdapter {
  readonly provider: string;
  exportSources(input: { resourceId: string; title: string; snapshot: Record<string, unknown> }): Promise<{ markdown: string; referenceLinks: string[] }>;
  parseTextToBlocks(input: { text: string; title?: string }): Promise<{ blocks: Array<Record<string, unknown>>; source: string }>;
  importFlashcards?(input: { csv: string }): Promise<{ cards: Array<{ front: string; back: string }> }>;
}

export const HUB_NOTEBOOKLM_DETERMINISTIC_PROVIDER = 'deterministic';

export const HubNotebookLmFlashcardImportSchema = HubFlashcardCsvImportSchema;
