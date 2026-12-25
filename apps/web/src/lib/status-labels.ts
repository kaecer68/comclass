import type { SessionStatus } from '@comclass/contracts';

export const SESSION_STATUS_LABELS: Record<SessionStatus, string> = {
  scheduled: '尚未開課',
  pre_class: '課前預習',
  live: '上課中',
  paused: '已暫停',
  ended: '已下課',
};

export const LINK_STATUS_LABELS: Record<string, string> = {
  pending: '待審核',
  approved: '已核准',
  revoked: '已撤銷',
};
