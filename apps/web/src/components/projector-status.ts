import type { ProjectedRoomState } from '@comclass/contracts';

/**
 * 大屏目前投影內容的說明文字。
 * blank 代表教師已停止投影，大屏不再顯示任何課堂內容。
 */
export function projectorContentLabel(state: ProjectedRoomState): string {
  switch (state.projectorView) {
    case 'blank':
      return '已停止投影（大屏是空白畫面）';
    case 'spotlight':
      return state.spotlight
        ? `學生作品：${state.spotlight.authorLabel}`
        : '學生作品（尚未廣播）';
    case 'field_stream':
      return '外景素材瀑布流';
    case 'field_map':
      return '外景地圖';
    default:
      return state.activeBlock?.title
        ? `課堂內容：${state.activeBlock.title}`
        : '尚未選擇任何內容';
  }
}

/** 大屏是否正在投影；停止投影（blank）時為 false。 */
export function isProjecting(state: ProjectedRoomState): boolean {
  return state.projectorView !== 'blank';
}

/**
 * 教師端預覽用的大屏狀態。
 * 大屏以匿名代號廣播學生作品，教師預覽也改成匿名代號，
 * 避免預覽畫面與真正大屏不一致。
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
