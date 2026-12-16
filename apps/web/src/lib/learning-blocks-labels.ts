/**
 * M8.5-B 自主學習、錯題本與自我評測的可見文案（單一真相）。
 *
 * - 各元件不得各自硬寫「進行順利／卡關求助／微調方向」或錯因清單。
 * - 使用者可見字串禁用清單只供測試斷言「畫面上不得出現」，不得出現在任何文案。
 * - 用語一律台灣正體中文，時間格式沿用 lib/assignment-labels.ts。
 */
import type {
  ErrorCause,
  SelfDirectedCategory,
  SelfDirectedMilestone,
  SelfDirectedMood,
  SelfDirectedPlanStatus,
  SelfAssessmentPhase,
} from '@comclass/contracts';
import type { StatusTone } from '../components/ui/Chip.js';

/** 每週紀錄的三種執行狀態 */
export const MOOD_LABELS: Record<SelfDirectedMood, { label: string; tone: StatusTone }> = {
  smooth: { label: '進行順利', tone: 'live' },
  stuck: { label: '卡關求助', tone: 'lock' },
  adjust: { label: '微調方向', tone: 'neutral' },
};

/** 計畫狀態（學生端） */
export const PLAN_STATUS_LABELS: Record<SelfDirectedPlanStatus, { label: string; tone: StatusTone }> = {
  draft: { label: '草稿（尚未送出）', tone: 'neutral' },
  pending_approval: { label: '待指導老師審核', tone: 'lock' },
  active: { label: '執行中（指導老師已核准）', tone: 'live' },
  completed: { label: '已完成', tone: 'live' },
  archived: { label: '已封存', tone: 'neutral' },
};

/** 教師指導雷達的狀態（教師端） */
export const RADAR_STATUS_LABELS = {
  needs_approval: { label: '待審核計畫書', tone: 'lock' },
  stuck: { label: '卡關求助', tone: 'lock' },
  smooth: { label: '進行順利', tone: 'live' },
} as const;

export type RadarStatusKey = keyof typeof RADAR_STATUS_LABELS;

/** 自主學習類型 */
export const CATEGORY_LABELS: Record<SelfDirectedCategory, string> = {
  coding: '程式實作',
  language: '語言自學',
  science: '自然探究',
  humanities: '人文田野',
  other: '其他',
};

/** 自我評測階段 */
export const ASSESSMENT_PHASE_LABELS: Record<SelfAssessmentPhase, string> = {
  pre: '課前',
  post: '課後',
  practice: '練習',
};

/** 錯因晶片（固定 5 顆，順序不可調） */
export const ERROR_CAUSES: readonly ErrorCause[] = [
  '觀念模糊',
  '計算粗心',
  '題意誤解',
  '公式忘記',
  '時間不夠',
];

/** 拍題收錄最多可選的錯因數（與契約上限一致） */
export const MAX_CAPTURE_CAUSES = 5;

/** 起步範本（4 類台灣高中常見自主學習方向） */
export interface PlanTemplate {
  category: SelfDirectedCategory;
  label: string;
  title: string;
  motivation: string;
  milestones: SelfDirectedMilestone[];
}

export const PLAN_TEMPLATES: readonly PlanTemplate[] = [
  {
    category: 'coding',
    label: '程式實作',
    title: '做一個解決生活問題的小工具',
    motivation: '想用程式解決自己在意的生活問題，從零做出能用的作品。',
    milestones: [
      { title: '環境安裝與基礎語法', weeks: '第 1–3 週', hours: 4, description: '裝好開發環境、學會基本語法並跑出第一個小程式。' },
      { title: '需求拆解與資料結構', weeks: '第 4–8 週', hours: 5, description: '把想法拆成可執行步驟，決定要存哪些資料。' },
      { title: '核心功能完成與測試', weeks: '第 9–14 週', hours: 6, description: '完成主要功能並用不同測試資料驗證。' },
      { title: '整理作品與公開說明', weeks: '第 15–18 週', hours: 3, description: '整理成果、錄影說明使用方式與遇到的問題。' },
    ],
  },
  {
    category: 'language',
    label: '語言自學',
    title: '自學一門語言到能開口溝通',
    motivation: '想把語言學到能真的用，不是只考試。',
    milestones: [
      { title: '發音與基礎句型', weeks: '第 1–3 週', hours: 4, description: '熟悉發音規則並能組出基本句子。' },
      { title: '日常主題練習', weeks: '第 4–8 週', hours: 5, description: '用日常情境練習對話並整理常用語。' },
      { title: '閱讀與聽力輸入', weeks: '第 9–14 週', hours: 5, description: '每週讀一篇短文、聽一段對話並做筆記。' },
      { title: '成果演練與檢討', weeks: '第 15–18 週', hours: 4, description: '完成一段自我介紹或短文分享並回顧。' },
    ],
  },
  {
    category: 'science',
    label: '自然探究',
    title: '用實驗回答一個自然科學問題',
    motivation: '對自然現象有興趣，想自己動手做實驗找出答案。',
    milestones: [
      { title: '問題定義與文獻整理', weeks: '第 1–3 週', hours: 4, description: '把問題問清楚並查閱相關資料。' },
      { title: '實驗設計與工具準備', weeks: '第 4–8 週', hours: 5, description: '設計對照組、準備器材與紀錄表。' },
      { title: '執行實驗與蒐集資料', weeks: '第 9–14 週', hours: 6, description: '依步驟操作並完整記錄每一次結果。' },
      { title: '數據分析與結論', weeks: '第 15–18 週', hours: 3, description: '整理圖表、比較差異並提出結論。' },
    ],
  },
  {
    category: 'humanities',
    label: '人文田野',
    title: '走訪現場做一份人文田野紀錄',
    motivation: '想透過實地走訪，認識自己生活的地方與其中的人。',
    milestones: [
      { title: '題目聚焦與路線規劃', weeks: '第 1–3 週', hours: 4, description: '縮小題目範圍並規劃可完成的走訪路線。' },
      { title: '訪談工具與倫理準備', weeks: '第 4–8 週', hours: 4, description: '擬訪談問題、確認對方意願並準備紀錄方式。' },
      { title: '實地走訪與紀錄', weeks: '第 9–14 週', hours: 6, description: '進行走訪，拍下照片並記錄觀察與對話。' },
      { title: '整理成果與反思', weeks: '第 15–18 週', hours: 4, description: '整理影像與逐字稿，寫下自己的觀察與反思。' },
    ],
  },
];

/** 教師一鍵點撥片語（固定 4 顆，順序不可調；第 1 顆需先確認再送出） */
export const GUIDANCE_PHRASES: readonly string[] = [
  '方向可行，核准執行',
  '建議縮小主題範圍',
  '請補上實作照片紀錄',
  '反思很具體，已確認進度',
];

/** 需先送出確認的點撥片語（核准屬狀態變更） */
export const APPROVE_PHRASE = GUIDANCE_PHRASES[0]!;

/** 點撥片語（第 2–4 顆可直接送出） */
export const DIRECT_GUIDANCE_PHRASES: readonly string[] = GUIDANCE_PHRASES.slice(1);

/**
 * 使用者可見字串禁用清單（M8.5-B 追加；含 lib/assignment-labels.ts 的既有清單）。
 * - 僅供測試斷言「畫面上不得出現」，不得出現在任何使用者可見文案。
 */
export const FORBIDDEN_LEARNING_BLOCK_TERMS: readonly string[] = [
  'self_directed_plan',
  'self_assessment_errorlog',
  'ClamAV',
  'EXIF',
  'RLS',
  'Socratic',
  'Spaced Repetition',
  'M8.5',
  'M8A',
  'Rubric',
  'RAG',
  'SHA-256',
  '不可否認',
  'peer_review',
  'errorlog',
  'error_notebook',
  'ai_tutor',
  'module_flags',
  'scan_status',
  'rotation_deg',
  'mastered_count',
  'next_review_at',
  'within_4mb_limit',
  'privacyThresholdMet',
  'concept_tag',
  'snapshot_before',
  'snapshot_after',
  'milestones',
  'worker',
  'queue',
  'token',
  'API',
  'DB',
  '蘇格拉底',
  '間隔複習',
  '間隔重複',
  '遺忘曲線',
  '複習演算法',
  '去陰影',
  '自動去陰影',
  '列級安全',
  '租戶隔離',
  '稽核',
  '雜湊',
  '掃毒',
  '病毒掃描',
];

/** 附件安全檢查狀態文字 */
export const SCAN_STATUS_LABELS = {
  none: '未上傳照片',
  pending: '安全檢查中…',
  scanning: '安全檢查中…',
  ready: '檔案已安全上傳 ✓',
  failed: '檔案處理失敗，請重新上傳',
  quarantined: '未通過安全檢查，已隔離',
  deleted: '檔案已移除，請重新上傳',
} as const;

/** 匯出狀態文字 */
export const EXPORT_STATUS_LABELS = {
  idle: '尚未彙整',
  pending: '彙整中…',
  processing: '彙整中…',
  ready: '已準備好',
  failed: '產生失敗，請再試一次',
} as const;

/** 校園學習歷程平台的單檔大小上限（4 MB） */
export const PORTFOLIO_FILE_SIZE_LIMIT_BYTES = 4 * 1024 * 1024;

/** 匿名熱點的最低作答人數（未達時整塊不呈現） */
export const ANONYMOUS_THRESHOLD_MIN = 5;

/** 逐步提示助教的最高階數 */
export const MAX_HINT_LEVEL = 3;

/** 每週紀錄時數上下限（與契約一致） */
export const WEEKLY_HOURS_MIN = 0.5;
export const WEEKLY_HOURS_MAX = 12;

/** 週次上限（與契約一致） */
export const MAX_WEEK_NO = 36;
