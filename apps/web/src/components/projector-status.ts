import type { ProjectedRoomState } from '@comclass/contracts';

/**
 * 投影畫面目前顯示內容的說明文字。
 * blank 代表教師已暫停投影，投影畫面不再顯示任何課堂內容。
 */
export function projectorContentLabel(state: ProjectedRoomState): string {
  switch (state.projectorView) {
    case 'blank':
      return '已暫停投影（投影畫面是空白畫面）';
    case 'spotlight':
      return state.spotlight
        ? `學生作品：${state.spotlight.authorLabel}`
        : '學生作品（尚未分享到投影畫面）';
    case 'field_stream':
      return '外景素材照片牆';
    case 'field_map':
      return '外景地圖';
    case 'field_live':
      return '外景即時直播';
    case 'flipped_dual':
      return '跨地域翻轉雙視窗';
    default:
      return state.activeBlock?.title
        ? `課堂內容：${state.activeBlock.title}`
        : '尚未選擇任何內容';
  }
}

/** 投影畫面是否正在顯示；暫停投影（blank）時為 false。 */
export function isProjecting(state: ProjectedRoomState): boolean {
  return state.projectorView !== 'blank';
}

/**
 * 教師端預覽用的投影畫面狀態。
 * 投影畫面以匿名代號分享學生作品，教師預覽也改成匿名代號，
 * 避免預覽畫面與真正的投影畫面不一致。
 */
export function projectorPreviewState(state: ProjectedRoomState): ProjectedRoomState {
  if (state.projectorView !== 'spotlight' || !state.spotlight) return state;
  const submission = state.submissions?.find(
    (candidate) => candidate.submissionId === state.spotlight?.submissionId,
  );
  const author = submission
    ? state.participants.find(
        (participant) => participant.participantId === submission.participantId,
      )
    : undefined;
  if (!author) return state;
  return {
    ...state,
    spotlight: { ...state.spotlight, authorLabel: author.anonAlias },
  };
}
