/**
 * M8.2 學習交流社群的使用者可見文案（單一真相）。
 *
 * 契約欄位名不變（kind／mode／status…），這裡只放使用者看得到的中文。
 */
import type {
  CommunityAttachmentStatus,
  CommunityGroupKind,
  CommunityGroupMode,
  CommunityMemberRole,
  CommunityMessageKind,
} from '@comclass/contracts';

/** 群組類型：課程群組／班級群組／小組與教研 */
export const COMMUNITY_GROUP_KIND_LABELS: Record<CommunityGroupKind, string> = {
  course: '課程群組',
  class: '班級群組',
  custom: '小組與教研',
};

/** 篩選晶片用 */
export const COMMUNITY_GROUP_FILTERS: { key: 'all' | 'class' | 'custom'; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'class', label: '班級群' },
  { key: 'custom', label: '小組與教研' },
];

/** 判斷群組屬於哪個篩選晶片 */
export function communityGroupFilterOf(kind: CommunityGroupKind): 'class' | 'custom' {
  return kind === 'custom' ? 'custom' : 'class';
}

/** 群組模式 */
export const COMMUNITY_GROUP_MODE_LABELS: Record<CommunityGroupMode, string> = {
  discussion: '討論模式',
  announcement: '僅公告',
};

/** 訊息種類 */
export const COMMUNITY_MESSAGE_KIND_LABELS: Record<CommunityMessageKind, string> = {
  message: '訊息',
  announcement: '公告',
  system: '系統通知',
};

/** 群組成員角色 */
export const COMMUNITY_MEMBER_ROLE_LABELS: Record<CommunityMemberRole, string> = {
  teacher: '教師',
  student: '學生',
};

/** 附件狀態（契約六態） */
export const COMMUNITY_ATTACHMENT_STATUS_LABELS: Record<CommunityAttachmentStatus, string> = {
  pending: '等待安全掃描',
  scanning: '安全掃描中…',
  ready: '已通過安全掃描・365 天有效',
  failed: '處理失敗',
  quarantined: '未通過安全掃描，已隔離',
  deleted: '已刪除',
};

/** 唯讀原因（唯讀時顯示在輸入列上方） */
export const COMMUNITY_CLOSED_NOTICE =
  '此交流群組已達自動關閉期限，目前為唯讀存檔狀態；如需繼續討論，請教師於上方「延長關閉時間」。';

export const COMMUNITY_ANNOUNCEMENT_MODE_NOTICE =
  '教師目前開啟公告模式，僅可閱讀公告與下載檔案。';

/** 已刪除訊息的固定文案 */
export const COMMUNITY_DELETED_MESSAGE_TEXT =
  '此訊息已撤回或由教師移除（系統已寫入稽核紀錄）';

/** 群組關閉後的最後訊息預覽 */
export const COMMUNITY_DELETED_PREVIEW_TEXT = '一則訊息已撤回／移除';

/** 檔案大小顯示（bytes → 可讀文字） */
export function formatAttachmentSize(sizeBytes: number): string {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return '0 KB';
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${Math.round(sizeBytes / 1024)} KB`;
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** 附件類型（以 MIME 判斷，顯示白話） */
export function attachmentKindLabel(mimeType: string, kind: 'file' | 'voice'): string {
  if (kind === 'voice') return '語音留言';
  if (mimeType.startsWith('image/')) return '圖片';
  if (mimeType.startsWith('audio/')) return '音訊';
  if (mimeType.startsWith('video/')) return '影片';
  if (mimeType === 'application/pdf') return 'PDF 檔';
  return '文件';
}

/** 秒數 → mm:ss */
export function formatDuration(durationMs: number | null | undefined): string {
  const total = Math.max(0, Math.round((durationMs ?? 0) / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
