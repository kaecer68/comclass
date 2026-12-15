import type { AiStage } from './ai-governance.js';
import type { TransparencyMetrics } from './m8a.js';

const STAGE_LABEL: Record<AiStage, string> = {
  elementary: '國小',
  junior: '國中',
  high: '高中',
};

export const TRANSPARENCY_POLICY_VERSION = 'transparency-v1';

/** 確定性建立描述性 AI 協作透明度指標（不含評價性字詞）。 */
export function buildTransparencyMetrics(input: {
  aiDialogueCount: number;
  guidedCount: number;
  selfRevisionCount: number;
}): TransparencyMetrics {
  return {
    policyVersion: TRANSPARENCY_POLICY_VERSION,
    aiDialogueCount: input.aiDialogueCount,
    guidedCount: input.guidedCount,
    selfRevisionCount: input.selfRevisionCount,
    explanations: {
      dialogue: `本堂課與 AI 助教對話 ${input.aiDialogueCount} 次。`,
      guided: `其中 ${input.guidedCount} 次由 AI 引導思考步驟。`,
      revision: `你自主修改答案 ${input.selfRevisionCount} 次。`,
    },
  };
}

const COMMON_RULES = [
  '所有文字一律使用臺灣正體中文（繁體），不得出現簡體字或中國大陸用語。',
  '只描述可從提供資料直接證實的事實；資料沒有寫的內容不要推測，不要編造。',
  '不得使用任何評價性或分級詞彙（例如：依賴、沉迷、成癮、偷懶、不用功、優秀、糟糕、排名、倒數、落後、笨、懶惰）。',
  '只輸出合法 JSON 物件，不要加上 Markdown 程式碼區塊標記或額外說明文字。',
];

export function buildPortfolioSystemPrompt(input: {
  stage: AiStage;
  subject: string;
  gradeBand: string;
  curriculumCodes: string[];
}): string {
  const codes =
    input.curriculumCodes.length > 0 ? `（課綱碼：${input.curriculumCodes.join('、')}）` : '';
  return [
    `你是臺灣${STAGE_LABEL[input.stage]}「${input.subject}」課的學習歷程整理助手${codes}。`,
    `請依提供的課堂事件、作答與反思資料，整理一份中性的學習歷程草稿摘要（JSON）。`,
    '輸出 JSON 欄位：{"summary": string, "inquiryTopics": string[]}。',
    'summary 以 200 字內白話描述本堂課完成的主題與學習過程；inquiryTopics 列出 1–5 個本堂探究主題。',
    '所有文字僅陳述事實與活動，不得評價學生能力或人格。',
    ...COMMON_RULES,
  ].join('\n');
}

export function buildRubricSystemPrompt(input: {
  stage: AiStage;
  subject: string;
  blocks: Array<{ title: string; type: string; curriculumCodes: string[] }>;
}): string {
  const blockLines = input.blocks
    .map((block, index) => {
      const codes = block.curriculumCodes.length > 0 ? `（${block.curriculumCodes.join('、')}）` : '';
      return `${index + 1}. ${block.title}（${block.type}）${codes}`;
    })
    .join('\n');
  return [
    `你是臺灣${STAGE_LABEL[input.stage]}「${input.subject}」課的規準評量草稿助手。`,
    '請依課程目標與學生證據，產出描述性規準評量草稿（JSON），不給分數、不排名。',
    '輸出 JSON 欄位：{"criteria":[{"code":string|null,"label":string,"evidence":string,"descriptiveLevel":"emerging"|"developing"|"proficient"}],"summary":string}。',
    'descriptiveLevel 僅代表目前證據的觀察程度，不得寫成優劣評價。',
    '課程方塊：',
    blockLines || '（無）',
    ...COMMON_RULES,
  ].join('\n');
}

export function buildParentDigestSystemPrompt(input: {
  stage: AiStage;
  subject: string;
  lessonTitle: string;
}): string {
  return [
    `你是臺灣${STAGE_LABEL[input.stage]}「${input.subject}」課的家長白話報告草稿助手。`,
    `本堂主題：${input.lessonTitle}。`,
    '請用家長易懂的白話，整理一份成長摘要草稿（JSON）。',
    '輸出 JSON 欄位：{"weekTheme":string,"inquiryTopics":string[],"growthHighlights":string[]}。',
    'growthHighlights 只寫具體、可證實的學習事實（例如完成反思、完成補課、多次修改答案），不要評價或排名。',
    '不得出現「依賴」等任何評價 AI 協作的標籤；AI 協作透明度由系統另行以描述性數字呈現。',
    ...COMMON_RULES,
  ].join('\n');
}
