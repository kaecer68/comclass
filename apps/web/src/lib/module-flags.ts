/**
 * R1（M7.8-A）學習模組開關（module_flags）前端對照。
 *
 * - API 回傳 snake_case（remote_video），前端一律用 camelCase（remoteVideo）。
 * - 轉換規則集中在這裡，元件不得各自硬寫旗標名。
 * - API 不可用時使用內建預設，預設不得全部打開。
 */

export const MODULE_FLAG_KEYS = [
  'remoteVideo',
  'recordingMakeup',
  'aiTutor',
  'fieldCapture',
  'learningCommunity',
  'contentMarket',
  'studentOpenResources',
  'portfolioDraft',
  'parentDigest',
  'selfAssessmentErrorlog',
  'selfDirectedPlan',
  'peerReview',
  'hubCommerce',
] as const;

export type ModuleFlagKey = (typeof MODULE_FLAG_KEYS)[number];

export type ModuleFlags = Record<ModuleFlagKey, boolean>;

/** API 旗標名 → 前端旗標名 */
const API_KEY_MAP: Record<string, ModuleFlagKey> = {
  remote_video: 'remoteVideo',
  recording_makeup: 'recordingMakeup',
  ai_tutor: 'aiTutor',
  field_capture: 'fieldCapture',
  learning_community: 'learningCommunity',
  content_market: 'contentMarket',
  student_open_resources: 'studentOpenResources',
  portfolio_draft: 'portfolioDraft',
  parent_digest: 'parentDigest',
  self_assessment_errorlog: 'selfAssessmentErrorlog',
  self_directed_plan: 'selfDirectedPlan',
  peer_review: 'peerReview',
  hub_commerce: 'hubCommerce',
};

/** API 不可用時的內建預設（視覺規格 §5.9） */
export const DEFAULT_MODULE_FLAGS: ModuleFlags = {
  remoteVideo: true,
  recordingMakeup: true,
  aiTutor: true,
  fieldCapture: true,
  learningCommunity: true,
  contentMarket: true,
  studentOpenResources: true,
  portfolioDraft: false,
  parentDigest: false,
  selfAssessmentErrorlog: false,
  selfDirectedPlan: false,
  peerReview: false,
  hubCommerce: false,
};

/** 唯讀「模組狀態」卡使用的可見名稱 */
export const MODULE_FLAG_LABELS: Record<ModuleFlagKey, string> = {
  remoteVideo: '線上教室',
  recordingMakeup: '課後回放與補課',
  aiTutor: 'AI 學習推薦',
  fieldCapture: '外景採集',
  learningCommunity: '學習交流社群',
  contentMarket: '教案市集',
  studentOpenResources: '公開學習資源探索',
  portfolioDraft: '學習檔案草稿',
  parentDigest: '家長報告摘要',
  selfAssessmentErrorlog: '自我評測與錯題本',
  selfDirectedPlan: '自主學習計畫',
  peerReview: '同儕互評',
  hubCommerce: '內容市集商業授權',
};

/** 把 API 的旗標物件轉成前端旗標物件；未知鍵忽略、缺漏鍵用預設值 */
export function toModuleFlags(raw: unknown): ModuleFlags {
  const result: ModuleFlags = { ...DEFAULT_MODULE_FLAGS };
  if (!raw || typeof raw !== 'object') return result;
  for (const [apiKey, value] of Object.entries(raw as Record<string, unknown>)) {
    const key = API_KEY_MAP[apiKey];
    if (!key) continue;
    if (typeof value === 'boolean') result[key] = value;
  }
  return result;
}

/** 目前開啟中的模組（唯讀模組狀態卡用） */
export function enabledModuleFlags(flags: ModuleFlags): ModuleFlagKey[] {
  return MODULE_FLAG_KEYS.filter((key) => flags[key]);
}
