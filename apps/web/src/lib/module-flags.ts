/**
 * M7.8 R3＋M8.2 學習模組開關（module_flags）前端對照。
 *
 * - API 回傳 snake_case（remote_video），前端一律用 camelCase（remoteVideo）。
 * - 轉換規則集中在這裡，元件不得各自硬寫旗標名。
 * - 14 鍵（含 student_group_start）；預設值與學段預設一律取自 @comclass/contracts（契約為單一真相）。
 * - API 不可用時使用內建預設，預設不得全部打開。
 */
import {
  DEFAULT_MODULE_FLAGS as CONTRACT_DEFAULT_MODULE_FLAGS,
  MODULE_FLAG_STAGE_PRESETS as CONTRACT_STAGE_PRESETS,
} from '@comclass/contracts';

export const MODULE_FLAG_KEYS = [
  'remoteVideo',
  'recordingMakeup',
  'aiTutor',
  'fieldCapture',
  'learningCommunity',
  'studentGroupStart',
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
  student_group_start: 'studentGroupStart',
  content_market: 'contentMarket',
  student_open_resources: 'studentOpenResources',
  portfolio_draft: 'portfolioDraft',
  parent_digest: 'parentDigest',
  self_assessment_errorlog: 'selfAssessmentErrorlog',
  self_directed_plan: 'selfDirectedPlan',
  peer_review: 'peerReview',
  hub_commerce: 'hubCommerce',
};

/** 前端旗標名 → API 旗標名 */
const FRONTEND_KEY_MAP: Record<ModuleFlagKey, string> = {
  remoteVideo: 'remote_video',
  recordingMakeup: 'recording_makeup',
  aiTutor: 'ai_tutor',
  fieldCapture: 'field_capture',
  learningCommunity: 'learning_community',
  studentGroupStart: 'student_group_start',
  contentMarket: 'content_market',
  studentOpenResources: 'student_open_resources',
  portfolioDraft: 'portfolio_draft',
  parentDigest: 'parent_digest',
  selfAssessmentErrorlog: 'self_assessment_errorlog',
  selfDirectedPlan: 'self_directed_plan',
  peerReview: 'peer_review',
  hubCommerce: 'hub_commerce',
};

/** 學段（國小／國中／高中職） */
export type ModuleFlagStage = 'elementary' | 'junior' | 'high';

export const MODULE_FLAG_STAGES: { key: ModuleFlagStage; label: string }[] = [
  { key: 'elementary', label: '國小' },
  { key: 'junior', label: '國中' },
  { key: 'high', label: '高中職' },
];

/** 全部關閉的底稿（轉換時的缺漏預設） */
const ALL_OFF: ModuleFlags = {
  remoteVideo: false,
  recordingMakeup: false,
  aiTutor: false,
  fieldCapture: false,
  learningCommunity: false,
  studentGroupStart: false,
  contentMarket: false,
  studentOpenResources: false,
  portfolioDraft: false,
  parentDigest: false,
  selfAssessmentErrorlog: false,
  selfDirectedPlan: false,
  peerReview: false,
  hubCommerce: false,
};

/** 把 API 旗標物件轉成前端旗標物件（缺漏鍵用 fallback） */
function mapApiFlags(raw: unknown, fallback: ModuleFlags): ModuleFlags {
  const result: ModuleFlags = { ...fallback };
  if (!raw || typeof raw !== 'object') return result;
  for (const [apiKey, value] of Object.entries(raw as Record<string, unknown>)) {
    const key = API_KEY_MAP[apiKey];
    if (!key) continue;
    if (typeof value === 'boolean') result[key] = value;
  }
  return result;
}

/** API 不可用時的內建預設（取自契約 DEFAULT_MODULE_FLAGS；不得預設全開） */
export const DEFAULT_MODULE_FLAGS: ModuleFlags = mapApiFlags(CONTRACT_DEFAULT_MODULE_FLAGS, ALL_OFF);

/** 學段一鍵預設（取自契約 MODULE_FLAG_STAGE_PRESETS） */
export const MODULE_FLAG_STAGE_PRESETS: Record<ModuleFlagStage, ModuleFlags> = {
  elementary: mapApiFlags(CONTRACT_STAGE_PRESETS.elementary, ALL_OFF),
  junior: mapApiFlags(CONTRACT_STAGE_PRESETS.junior, ALL_OFF),
  high: mapApiFlags(CONTRACT_STAGE_PRESETS.high, ALL_OFF),
};

/** 唯讀「模組狀態」卡使用的可見名稱 */
export const MODULE_FLAG_LABELS: Record<ModuleFlagKey, string> = {
  learningCommunity: '學習交流社群',
  studentGroupStart: '學生發起同班小組討論',
  remoteVideo: '線上教室（多方視訊會議）',
  recordingMakeup: '課後回放與缺席補課',
  fieldCapture: '外景採集與離線同步',
  contentMarket: '教案市集與分享授權',
  studentOpenResources: '學生公開學習資源探索',
  aiTutor: 'AI 學習推薦與課中引導',
  portfolioDraft: '學習檔案草稿與匯出',
  parentDigest: '家長學習報告',
  selfAssessmentErrorlog: '學習自我評測與個人錯題本',
  selfDirectedPlan: '自主學習計畫追蹤',
  peerReview: '同儕互評',
  hubCommerce: '內容市集商業授權',
};

/** 白話說明（不得出現里程碑代號；未實作功能標「即將推出」） */
export const MODULE_FLAG_DESCRIPTIONS: Record<ModuleFlagKey, string> = {
  learningCommunity: '課後即時對話、語音留言、雙層置頂與 365 天檔案庫。',
  studentGroupStart: '允許學生自建同班討論群；任課教師自動具備治理與檢視權。',
  remoteVideo: '深色專注視訊教室與遠距參與。',
  recordingMakeup: '錄影轉檔、校內播放器與補課完成追蹤。',
  fieldCapture: '手機端拍照與短影音紀錄，支援離線續傳。',
  contentMarket: '教師跨校公開教案瀏覽、CC 授權與複製改編共創。',
  studentOpenResources: '學生瀏覽開放微課與自學資源包。',
  aiTutor: '推薦適合的公開課與課中提示引導。',
  portfolioDraft: '課後自動彙整歷程草稿，可匯出教育部摘要。',
  parentDigest: '經教師核准後發布的家長手機端白話報告。',
  selfAssessmentErrorlog: '單元診斷與錯題收錄。即將推出。',
  selfDirectedPlan: '彈性學習週檢核。即將推出。',
  peerReview: '探究與實作分組互評。即將推出。',
  hubCommerce: '商業教案包與授權分潤。即將推出。',
};

/** 開關分組（行政與教師共用同一組分類） */
export const MODULE_FLAG_GROUPS: { key: string; label: string }[] = [
  { key: 'exchange', label: '交流與協作' },
  { key: 'classroom', label: '課堂與同步' },
  { key: 'content', label: '內容生態' },
  { key: 'learning', label: 'AI 與學習歷程' },
  { key: 'plugin', label: '可插拔擴充功能' },
];

const GROUP_OF: Record<ModuleFlagKey, string> = {
  learningCommunity: 'exchange',
  studentGroupStart: 'exchange',
  remoteVideo: 'classroom',
  recordingMakeup: 'classroom',
  fieldCapture: 'classroom',
  contentMarket: 'content',
  studentOpenResources: 'content',
  aiTutor: 'learning',
  portfolioDraft: 'learning',
  parentDigest: 'learning',
  selfAssessmentErrorlog: 'plugin',
  selfDirectedPlan: 'plugin',
  peerReview: 'plugin',
  hubCommerce: 'plugin',
};

/** 某一鍵所屬的分類 key */
export function moduleFlagGroup(key: ModuleFlagKey): string {
  return GROUP_OF[key];
}

/** 把 API 的旗標物件轉成前端旗標物件；未知鍵忽略、缺漏鍵用預設值 */
export function toModuleFlags(raw: unknown): ModuleFlags {
  return mapApiFlags(raw, DEFAULT_MODULE_FLAGS);
}

/**
 * 把 API 的旗標物件轉成「只含實際存在鍵」的前端旗標物件。
 *
 * - 用於「本班覆寫」判定：伺服器只回傳被覆寫的鍵，
 *   若補滿 14 鍵會把每一張卡都誤標成「本班覆寫」。
 */
export function toPartialModuleFlags(raw: unknown): Partial<ModuleFlags> {
  const result: Partial<ModuleFlags> = {};
  if (!raw || typeof raw !== 'object') return result;
  for (const [apiKey, value] of Object.entries(raw as Record<string, unknown>)) {
    const key = API_KEY_MAP[apiKey];
    if (!key) continue;
    if (typeof value === 'boolean') result[key] = value;
  }
  return result;
}

/** 前端旗標物件轉成 API 的旗標物件（PATCH 送出用） */
export function toApiModuleFlags(flags: Partial<ModuleFlags>): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  for (const key of MODULE_FLAG_KEYS) {
    const value = flags[key];
    if (typeof value === 'boolean') result[FRONTEND_KEY_MAP[key]] = value;
  }
  return result;
}

/** 契約的 API 旗標鍵（snake_case） */
export type ApiModuleFlagKey =
  | 'remote_video'
  | 'recording_makeup'
  | 'ai_tutor'
  | 'field_capture'
  | 'learning_community'
  | 'student_group_start'
  | 'content_market'
  | 'student_open_resources'
  | 'portfolio_draft'
  | 'parent_digest'
  | 'self_assessment_errorlog'
  | 'self_directed_plan'
  | 'peer_review'
  | 'hub_commerce';

/** 單一旗標：前端名 → API 名 */
export function toApiModuleFlagKey(key: ModuleFlagKey): ApiModuleFlagKey {
  return FRONTEND_KEY_MAP[key] as ApiModuleFlagKey;
}

/** 目前開啟中的模組（唯讀模組狀態卡用） */
export function enabledModuleFlags(flags: ModuleFlags): ModuleFlagKey[] {
  return MODULE_FLAG_KEYS.filter((key) => flags[key]);
}
