import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '@comclass/ui';
import { validateCommunityAttachmentInput } from '@comclass/contracts';
import type {
  CommunityAttachment,
  CommunityContact,
  CommunityGroup,
  CommunityGroupDetail,
  CommunityMessage,
  CommunityPin,
  CommunityServerMessage,
} from '@comclass/contracts';
import { RoleShell } from '../RoleShell.js';
import { Card } from '../ui/Card.js';
import { AppButton } from '../ui/AppButton.js';
import { EmptyState, ErrorState, Skeleton } from '../ui/StateViews.js';
import { useModuleFlags } from '../ui/ModuleGate.js';
import { useAuth } from '../../lib/auth-context.js';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { uuidv7 } from '../../lib/ws-client.js';
import { CommunitySocket } from '../../lib/community-socket.js';
import type { CommunitySocketStatus } from '../../lib/community-socket.js';
import { isPaletteKey } from '../../lib/palette.js';
import type { PaletteKey } from '../../lib/palette.js';
import {
  COMMUNITY_ANNOUNCEMENT_MODE_NOTICE,
  COMMUNITY_CLOSED_NOTICE,
} from '../../lib/community-labels.js';
import { GroupListPane } from './GroupListPane.js';
import type { CommunityGroupFilter } from './GroupListPane.js';
import { ChatHeader } from './ChatHeader.js';
import { ChatSubtabs } from './ChatSubtabs.js';
import type { CommunitySubtab } from './ChatSubtabs.js';
import { PinnedStack } from './PinnedStack.js';
import { MessageList } from './MessageList.js';
import { ChatComposer } from './ChatComposer.js';
import { FileLibraryPanel } from './FileLibraryPanel.js';
import { AttachmentUploader } from './AttachmentUploader.js';
import { AnnouncementHistoryPanel } from './AnnouncementHistoryPanel.js';
import {
  ConfirmMessageActionDialog,
  ContactPickerDialog,
  EditCloseTimeDialog,
  EditMessageDialog,
  GroupTagDialog,
  PublishAnnouncementDialog,
  StartGroupClassDialog,
  StudentCreateTeamDialog,
} from './CommunityDialogs.js';

const PAGE_SIZE = 30;

/** 附件安全掃描／語音轉寫的輪詢間隔（毫秒） */
const ATTACHMENT_POLL_MS = 2000;

type ListState = 'loading' | 'ready' | 'error';

/**
 * 學習交流社群（M8.2 視覺規格 §3）。
 *
 * 權限裁切（SSOT §4）：
 * - 教師：通訊錄選員建群／群組立即開課／發布置頂公告／公告模式切換／延長關閉時間／移除他人訊息。
 * - 學生：群組討論＋傳檔＋語音＋置頂自己的留言（最多 2 則）。
 *
 * 學生的 DOM 裡不得存在任何教師控制項（不是 hidden、不是 disabled）。
 */
export function CommunityWorkspace({ role }: { role: 'teacher' | 'student' }) {
  const { user } = useAuth();
  const flags = useModuleFlags();
  const toast = useToast();
  const navigate = useNavigate();
  const isTeacher = role === 'teacher';
  const currentUserId = user?.id ?? null;

  const [groups, setGroups] = useState<CommunityGroup[]>([]);
  const [listState, setListState] = useState<ListState>('loading');
  const [listError, setListError] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(true);

  const [filter, setFilter] = useState<CommunityGroupFilter>('all');
  const [search, setSearch] = useState('');
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CommunityGroupDetail | null>(null);
  const [detailState, setDetailState] = useState<ListState>('loading');
  const [detailError, setDetailError] = useState<string | null>(null);

  const [messages, setMessages] = useState<CommunityMessage[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [messageError, setMessageError] = useState<string | null>(null);

  const [files, setFiles] = useState<CommunityAttachment[]>([]);
  const [hasMoreFiles, setHasMoreFiles] = useState(false);
  const [filesState, setFilesState] = useState<ListState>('loading');
  const [filesError, setFilesError] = useState<string | null>(null);
  const [loadingMoreFiles, setLoadingMoreFiles] = useState(false);

  const [subtab, setSubtab] = useState<CommunitySubtab>('chat');
  const [mobileView, setMobileView] = useState<'list' | 'chat'>('list');
  const [socketStatus, setSocketStatus] = useState<CommunitySocketStatus>('idle');
  const [composerError, setComposerError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [tagTarget, setTagTarget] = useState<CommunityGroup | null>(null);
  const [contactOpen, setContactOpen] = useState(false);
  const [contacts, setContacts] = useState<CommunityContact[]>([]);
  const [announcementOpen, setAnnouncementOpen] = useState(false);
  const [startClassOpen, setStartClassOpen] = useState(false);
  const [closeTimeOpen, setCloseTimeOpen] = useState(false);
  const [editMessage, setEditMessage] = useState<CommunityMessage | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    | { kind: 'recall' | 'remove'; message: CommunityMessage }
    | null
  >(null);
  const [teamOpen, setTeamOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [classmates, setClassmates] = useState<CommunityContact[]>([]);
  const [myCourses, setMyCourses] = useState<{ id: string; name: string }[]>([]);
  const [teamCourseId, setTeamCourseId] = useState<string | null>(null);

  const socketRef = useRef<CommunitySocket | null>(null);
  const detailRef = useRef<CommunityGroupDetail | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [playedSeconds, setPlayedSeconds] = useState(0);

  const token = getToken();

  /* ── 群組清單 ─────────────────────────────────────────────────────── */

  const loadGroups = useCallback(async () => {
    if (!token) return;
    setListState('loading');
    try {
      const response = await apiClient.listCommunityGroups(token);
      setEnabled(response.enabled !== false);
      setGroups(response.groups ?? []);
      setListState('ready');
      setListError(null);
    } catch (cause) {
      setListError(getErrorMessage(cause));
      setListState('error');
    }
  }, [token]);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  /* ── 群組詳情／訊息／檔案 ─────────────────────────────────────────── */

  const loadDetail = useCallback(
    async (groupId: string) => {
      if (!token) return;
      setDetailState('loading');
      setDetailError(null);
      try {
        const result = await apiClient.getCommunityGroup(groupId, token);
        setDetail(result);
        setDetailState('ready');
      } catch (cause) {
        setDetailError(getErrorMessage(cause));
        setDetailState('error');
      }
    },
    [token],
  );

  const loadMessages = useCallback(
    async (groupId: string) => {
      if (!token) return;
      setMessageError(null);
      try {
        const result = await apiClient.listCommunityMessages(groupId, { limit: PAGE_SIZE }, token);
        setMessages(result.messages ?? []);
        setHasMoreMessages(Boolean(result.hasMore));
      } catch (cause) {
        setMessageError(getErrorMessage(cause));
      }
    },
    [token],
  );

  const loadFiles = useCallback(
    async (groupId: string) => {
      if (!token) return;
      setFilesState('loading');
      setFilesError(null);
      try {
        const result = await apiClient.listCommunityFiles(groupId, { limit: PAGE_SIZE }, token);
        setFiles(result.files ?? []);
        setHasMoreFiles(Boolean(result.hasMore));
        setFilesState('ready');
      } catch (cause) {
        setFilesError(getErrorMessage(cause));
        setFilesState('error');
      }
    },
    [token],
  );

  const selectGroup = useCallback(
    async (group: CommunityGroup) => {
      setActiveGroupId(group.id);
      setMobileView('chat');
      setMessages([]);
      setFiles([]);
      setSubtab('chat');
      setComposerError(null);
      await Promise.all([loadDetail(group.id), loadMessages(group.id), loadFiles(group.id)]);
      void apiClient.markCommunityRead(group.id, token).catch(() => undefined);
      setGroups((current) =>
        current.map((item) => (item.id === group.id ? { ...item, unreadCount: 0 } : item)),
      );
    },
    [loadDetail, loadFiles, loadMessages, token],
  );

  /* ── WebSocket（短效 wsToken；絕不把長效 JWT 放進 URL） ───────────── */

  useEffect(() => {
    if (!activeGroupId || !token || !enabled) return;
    const socket = new CommunitySocket({
      groupId: activeGroupId,
      getWsToken: async () => {
        const response = await apiClient.createCommunityWsToken(activeGroupId, token);
        return response.wsToken;
      },
      onStatus: setSocketStatus,
      onMessage: (message: CommunityServerMessage) => {
        handleServerMessage(message);
      },
      onReconnect: () => {
        void loadMessages(activeGroupId);
      },
    });
    socketRef.current = socket;
    socket.connect();
    return () => {
      socket.close();
      socketRef.current = null;
    };
  }, [activeGroupId, token, enabled]);

  const upsertMessage = useCallback((message: CommunityMessage) => {
    setMessages((current) => {
      const index = current.findIndex((item) => item.id === message.id);
      if (index >= 0) {
        const next = [...current];
        next[index] = message;
        return next;
      }
      return [...current, message];
    });
  }, []);

  /**
   * 置頂狀態同步：訊息帶 pinId、detail.pins 去重（同一則訊息只留一筆置頂）。
   */
  const applyPin = useCallback((pin: CommunityPin) => {
    setMessages((current) =>
      current.map((message) =>
        pin.targetType === 'message' && pin.targetMessageId && message.id === pin.targetMessageId
          ? { ...message, pinId: pin.id }
          : message,
      ),
    );
    setDetail((current) => {
      if (!current) return current;
      const rest = current.pins.filter(
        (item) =>
          item.id !== pin.id &&
          !(
            pin.targetType === 'message' &&
            pin.targetMessageId &&
            item.targetMessageId === pin.targetMessageId
          ),
      );
      return { ...current, pins: [...rest, pin] };
    });
  }, []);

  const dropPin = useCallback((pinId: string) => {
    setMessages((current) =>
      current.map((message) => (message.pinId === pinId ? { ...message, pinId: null } : message)),
    );
    setDetail((current) =>
      current ? { ...current, pins: current.pins.filter((pin) => pin.id !== pinId) } : current,
    );
  }, []);

  /** 附件狀態更新（安全掃描／語音轉寫完成後同步到訊息與檔案庫） */
  const applyAttachment = useCallback((attachment: CommunityAttachment) => {
    setMessages((current) =>
      current.map((message) =>
        message.attachments.some((item) => item.id === attachment.id)
          ? {
              ...message,
              attachments: message.attachments.map((item) =>
                item.id === attachment.id ? attachment : item,
              ),
            }
          : message,
      ),
    );
    setFiles((current) =>
      current.map((file) => (file.id === attachment.id ? attachment : file)),
    );
  }, []);

  /** 尚未完成安全掃描／語音轉寫的附件 id（需要輪詢） */
  const scanningAttachmentIds = useMemo(() => {
    const ids = new Set<string>();
    const track = (attachment: CommunityAttachment) => {
      if (attachment.status === 'pending' || attachment.status === 'scanning') {
        ids.add(attachment.id);
      }
    };
    for (const message of messages) {
      for (const attachment of message.attachments) track(attachment);
    }
    for (const file of files) track(file);
    return [...ids].sort();
  }, [files, messages]);

  /** 待輪詢的附件 id（以 ref 保存，避免新訊息進來就重啟計時器） */
  const scanningIdsRef = useRef<string[]>([]);
  useEffect(() => {
    scanningIdsRef.current = scanningAttachmentIds;
  }, [scanningAttachmentIds]);

  /**
   * 仍在安全掃描／語音轉寫中的附件：每 2 秒輪詢一次 metadata，
   * 讓「安全掃描中…」「語音處理中…」不會卡住不動。
   */
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    const timer = setInterval(() => {
      for (const id of scanningIdsRef.current) {
        void apiClient
          .getCommunityAttachment(id, token)
          .then((response) => {
            if (cancelled) return;
            applyAttachment(response);
          })
          .catch(() => undefined);
      }
    }, ATTACHMENT_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [applyAttachment, token]);

  /**
   * 置頂公告同步：伺服器回傳的 pinnedAnnouncement 為準；
   * 當本地已載入的公告訊息更新（WS 或本地發布）時，以最新的公告訊息補正。
   */
  useEffect(() => {
    const announcements = messages.filter((message) => message.kind === 'announcement');
    if (announcements.length === 0) return;
    const latest = announcements[announcements.length - 1];
    if (!latest) return;
    setDetail((current) => {
      if (!current) return current;
      const server = current.pinnedAnnouncement;
      if (server && server.id === latest.id) return current;
      if (server && server.createdAt > latest.createdAt) return current;
      return {
        ...current,
        pinnedAnnouncement: {
          id: latest.id,
          content: latest.content,
          senderDisplayName: latest.senderDisplayName,
          createdAt: latest.createdAt,
        },
      };
    });
  }, [messages]);

  function handleServerMessage(message: CommunityServerMessage) {
    switch (message.type) {
      case 'community.message.created':
        // deduplicated 時伺服器回傳同一則訊息；upsert 以 id 去重，不會產生第二則
        upsertMessage(message.message);
        break;
      case 'community.message.updated':
        upsertMessage(message.message);
        break;
      case 'community.message.deleted':
        setMessages((current) =>
          current.map((item) =>
            item.id === message.messageId
              ? { ...item, deletedAt: new Date().toISOString(), content: '' }
              : item,
          ),
        );
        break;
      case 'community.announcement.created':
        upsertMessage(message.message);
        break;
      case 'community.pin.created':
        applyPin(message.pin);
        break;
      case 'community.pin.removed':
        dropPin(message.pinId);
        break;
      case 'community.group.updated':
        setDetail((current) => (current ? { ...current, ...message.group } : current));
        setGroups((current) =>
          current.map((item) => (item.id === message.group.id ? { ...item, ...message.group } : item)),
        );
        break;
      case 'community.notification':
        toast.show({
          title:
            message.kind === 'announcement'
              ? `${detailRef.current?.name ?? '交流群組'} 有新公告`
              : '教師已處理並撤銷你的置頂',
          description: message.text.slice(0, 60),
          variant: 'info',
        });
        break;
      case 'community.error':
        setComposerError(message.message);
        break;
      default:
        break;
    }
  }

  /* ── 動作 ─────────────────────────────────────────────────────────── */

  const upsertGroup = useCallback((group: CommunityGroup) => {
    setGroups((current) => current.map((item) => (item.id === group.id ? { ...item, ...group } : item)));
  }, []);

  async function sendMessage(content: string) {
    if (!activeGroupId || !token) return;
    setComposerError(null);
    try {
      const message = await apiClient.createCommunityMessage(
        activeGroupId,
        { content, clientMutationId: uuidv7() },
        token,
      );
      upsertMessage(message);
    } catch (cause) {
      setComposerError(getErrorMessage(cause));
    }
  }

  async function sendWithAttachments(content: string, attachmentIds: string[]) {
    if (!activeGroupId || !token) return;
    setComposerError(null);
    try {
      const message = await apiClient.createCommunityMessage(
        activeGroupId,
        { content: content || undefined, clientMutationId: uuidv7(), attachmentIds },
        token,
      );
      upsertMessage(message);
      void loadFiles(activeGroupId);
    } catch (cause) {
      setComposerError(getErrorMessage(cause));
    }
  }

  async function uploadFile(file: File, kind: 'file' | 'voice', durationMs?: number) {
    if (!activeGroupId || !token) return null;
    const validation = validateCommunityAttachmentInput({
      mimeType: file.type,
      sizeBytes: file.size,
      kind,
    });
    if (!validation.ok) {
      setComposerError(validation.message);
      return null;
    }
    const created = await apiClient.createCommunityAttachment(
      activeGroupId,
      {
        fileName: file.name,
        mimeType: validation.mimeType,
        sizeBytes: file.size,
        kind: validation.kind,
        ...(durationMs !== undefined ? { durationMs } : {}),
      },
      token,
    );
    const upload = await fetch(created.uploadUrl, {
      method: 'PUT',
      headers: { 'content-type': validation.mimeType },
      body: file,
    });
    if (!upload.ok) throw new Error('檔案上傳失敗，請稍後再試一次。');
    await apiClient.finalizeCommunityAttachment(activeGroupId, created.attachment.id, token);
    return created.attachment;
  }

  async function handleAttach(files: File[]) {
    if (!activeGroupId) return;
    setUploading(true);
    setComposerError(null);
    try {
      const attachmentIds: string[] = [];
      for (const file of files) {
        const attachment = await uploadFile(file, 'file');
        if (attachment) attachmentIds.push(attachment.id);
      }
      if (attachmentIds.length > 0) await sendWithAttachments('', attachmentIds);
    } catch (cause) {
      setComposerError(getErrorMessage(cause));
    } finally {
      setUploading(false);
    }
  }

  async function handleVoiceSubmit(blob: Blob, durationMs: number) {
    setRecording(false);
    if (!activeGroupId) return;
    setUploading(true);
    setComposerError(null);
    try {
      const file = new File([blob], `voice-${Date.now()}.webm`, { type: blob.type || 'audio/webm' });
      const attachment = await uploadFile(file, 'voice', durationMs);
      if (attachment) await sendWithAttachments('', [attachment.id]);
    } catch (cause) {
      setComposerError(getErrorMessage(cause));
    } finally {
      setUploading(false);
    }
  }

  async function handlePin(message: CommunityMessage) {
    if (!activeGroupId || !token) return;
    const isMine = message.senderUserId === currentUserId;
    if (!isMine && !isTeacher) {
      toast.show({ title: '只能置頂自己的留言', variant: 'error' });
      return;
    }
    if (!isTeacher && studentPinCount >= 2) {
      toast.show({ title: '同一群組最多置頂 2 則，請先撤銷舊置頂', variant: 'error' });
      return;
    }
    try {
      const response = await apiClient.createCommunityPin(
        activeGroupId,
        { targetType: 'message', targetId: message.id },
        token,
      );
      if (response?.pin) applyPin(response.pin);
      toast.show({ title: '已置頂訊息', variant: 'success' });
      await loadDetail(activeGroupId);
    } catch (cause) {
      toast.show({ title: '置頂失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function handleUnpin(message: CommunityMessage) {
    if (!activeGroupId || !token || !message.pinId) return;
    try {
      await apiClient.deleteCommunityPin(activeGroupId, message.pinId, token);
      dropPin(message.pinId);
      toast.show({ title: '已撤銷置頂', variant: 'success' });
      await loadDetail(activeGroupId);
    } catch (cause) {
      toast.show({ title: '撤銷置頂失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function handleRevokePin(pin: CommunityPin) {
    if (!activeGroupId || !token) return;
    try {
      await apiClient.deleteCommunityPin(activeGroupId, pin.id, token);
      dropPin(pin.id);
      toast.show({ title: '已撤銷置頂', variant: 'success' });
      await loadDetail(activeGroupId);
    } catch (cause) {
      toast.show({ title: '撤銷置頂失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function handleEditMessage(content: string) {
    if (!token || !editMessage) return;
    try {
      const updated = await apiClient.editCommunityMessage(editMessage.id, { content }, token);
      upsertMessage(updated);
      setEditMessage(null);
      toast.show({ title: '已更新訊息', variant: 'success' });
    } catch (cause) {
      toast.show({ title: '編輯失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function handleConfirmAction() {
    if (!token || !confirmAction) return;
    try {
      await apiClient.deleteCommunityMessage(confirmAction.message.id, token);
      toast.show({
        title: confirmAction.kind === 'recall' ? '已撤回訊息' : '已移除訊息',
        variant: 'success',
      });
      setConfirmAction(null);
      await loadMessages(confirmAction.message.groupId);
    } catch (cause) {
      toast.show({ title: '操作失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function handlePublishAnnouncement(content: string) {
    if (!activeGroupId || !token) return;
    try {
      const message = await apiClient.createCommunityAnnouncement(
        activeGroupId,
        { content, clientMutationId: uuidv7() },
        token,
      );
      upsertMessage(message);
      setAnnouncementOpen(false);
      toast.show({ title: '已發布公告', variant: 'success' });
      await loadDetail(activeGroupId);
    } catch (cause) {
      toast.show({ title: '公告失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function handleStartClass() {
    if (!activeGroupId || !token) return;
    try {
      const response = await apiClient.startCommunityClass(activeGroupId, token);
      sessionStorage.setItem(
        `comclass.lead.${response.sessionId}`,
        JSON.stringify({
          token: response.wsToken,
          deliveryMode: response.deliveryMode,
          auditCode: response.auditCode,
        }),
      );
      setStartClassOpen(false);
      navigate(`/sessions/${response.sessionId}/lead`);
    } catch (cause) {
      toast.show({ title: '開課失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function handleUpdateCloseTime(autoCloseAt: string | null) {
    if (!activeGroupId || !token) return;
    try {
      const group = await apiClient.updateCommunityGroup(activeGroupId, { autoCloseAt }, token);
      upsertGroup(group);
      setDetail((current) => (current ? { ...current, ...group } : current));
      setCloseTimeOpen(false);
      toast.show({ title: '已更新關閉時間', variant: 'success' });
    } catch (cause) {
      toast.show({ title: '更新失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function handleToggleMode() {
    if (!activeGroupId || !token || !detail) return;
    const nextMode = detail.mode === 'announcement' ? 'discussion' : 'announcement';
    try {
      const group = await apiClient.updateCommunityGroup(activeGroupId, { mode: nextMode }, token);
      upsertGroup(group);
      setDetail((current) => (current ? { ...current, ...group } : current));
      toast.show({
        title: nextMode === 'announcement' ? '已切換為公告模式' : '已恢復討論模式',
        variant: 'success',
      });
    } catch (cause) {
      toast.show({ title: '切換失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function handleSaveTag(text: string, color: PaletteKey) {
    if (!token || !tagTarget) return;
    const targetId = tagTarget.id;
    try {
      await apiClient.updateCommunityPrefs(
        targetId,
        { stickyNoteText: text || null, stickyNoteColor: color },
        token,
      );
      setGroups((current) =>
        current.map((item) =>
          item.id === targetId
            ? {
                ...item,
                prefs: {
                  ...item.prefs,
                  stickyNoteText: text || null,
                  stickyNoteColor: color,
                },
              }
            : item,
        ),
      );
      setTagTarget(null);
      toast.show({ title: '已儲存個人標籤', variant: 'success' });
    } catch (cause) {
      toast.show({ title: '儲存失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function handleClearTag() {
    if (!token || !tagTarget) return;
    const targetId = tagTarget.id;
    try {
      await apiClient.updateCommunityPrefs(
        targetId,
        { stickyNoteText: null, stickyNoteColor: null },
        token,
      );
      setGroups((current) =>
        current.map((item) =>
          item.id === targetId
            ? { ...item, prefs: { ...item.prefs, stickyNoteText: null, stickyNoteColor: null } }
            : item,
        ),
      );
      setTagTarget(null);
      toast.show({ title: '已清除個人標籤', variant: 'success' });
    } catch (cause) {
      toast.show({ title: '清除失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function handleMove(group: CommunityGroup, direction: 'up' | 'down') {
    if (!token) return;
    const ordered = [...groups].sort((a, b) => a.prefs.sortOrder - b.prefs.sortOrder);
    const index = ordered.findIndex((item) => item.id === group.id);
    if (index < 0) return;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= ordered.length) return;
    const reordered = [...ordered];
    const [moved] = reordered.splice(index, 1);
    if (!moved) return;
    reordered.splice(targetIndex, 0, moved);
    /**
     * 重新編號為連續索引 0..N-1。
     * 既有 sortOrder 可能全部是 0（預設值），此時「交換兩個 0」不會換位；
     * 只有在編號後才會真正移動。
     */
    const nextOrder = new Map(reordered.map((item, position) => [item.id, position]));
    setGroups((current) =>
      current.map((item) => {
        const next = nextOrder.get(item.id);
        if (next === undefined) return item;
        return { ...item, prefs: { ...item.prefs, sortOrder: next } };
      }),
    );
    try {
      for (const item of reordered) {
        const next = nextOrder.get(item.id);
        if (next === undefined || next === item.prefs.sortOrder) continue;
        await apiClient.updateCommunityPrefs(item.id, { sortOrder: next }, token);
      }
      await loadGroups();
    } catch (cause) {
      await loadGroups();
      toast.show({ title: '排序失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function handleCreateGroup(input: {
    name?: string;
    autoCloseAt: string | null;
    memberIds: string[];
  }) {
    if (!token) return;
    try {
      const group = await apiClient.createCommunityGroup(
        {
          ...(input.name ? { name: input.name } : {}),
          kind: 'custom',
          memberIds: input.memberIds,
          // 建立端點直接帶關閉期限：學生建群不得呼叫僅教師可用的 PATCH。
          ...(input.autoCloseAt ? { autoCloseAt: input.autoCloseAt } : {}),
        },
        token,
      );
      setContactOpen(false);
      toast.show({ title: '已建立專屬群組', variant: 'success' });
      await loadGroups();
      setActiveGroupId(group.id);
    } catch (cause) {
      toast.show({ title: '建立失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function openContactPicker() {
    setContactOpen(true);
    if (!token || contacts.length > 0) return;
    try {
      const response = await apiClient.listCommunityContacts(undefined, token);
      setContacts(response.contacts ?? []);
    } catch (cause) {
      toast.show({ title: '載入通訊錄失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function openTeamDialog() {
    setTeamOpen(true);
    if (!token || myCourses.length > 0) return;
    try {
      const courses = await apiClient.listCourses(token);
      setMyCourses(
        courses.map((course) => ({ id: course.id, name: course.name })),
      );
    } catch (cause) {
      toast.show({ title: '載入班級失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function selectTeamCourse(courseId: string) {
    setTeamCourseId(courseId);
    setClassmates([]);
    if (!token || !courseId) return;
    try {
      const response = await apiClient.listCommunityClassmates(courseId, token);
      setClassmates(response.contacts ?? []);
    } catch (cause) {
      toast.show({ title: '載入同學名單失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function handleCreateTeam(input: {
    name: string;
    autoCloseAt: string | null;
    memberIds: string[];
  }) {
    if (!token || !teamCourseId) return;
    try {
      await apiClient.createCommunityGroup(
        {
          name: input.name,
          courseId: teamCourseId,
          memberIds: input.memberIds,
          // 學生建群：關閉期限在建群時一併送出，不事後呼叫教師專用的 PATCH。
          ...(input.autoCloseAt ? { autoCloseAt: input.autoCloseAt } : {}),
        },
        token,
      );
      setTeamOpen(false);
      toast.show({ title: '已建立小組討論群', variant: 'success' });
      await loadGroups();
    } catch (cause) {
      toast.show({ title: '建立失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function downloadAttachment(attachment: CommunityAttachment) {
    if (!token) return;
    try {
      const response = await apiClient.getCommunityAttachmentDownload(attachment.id, token);
      const link = document.createElement('a');
      link.href = response.url;
      link.download = attachment.fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (cause) {
      toast.show({ title: '下載失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function toggleVoice(attachment: CommunityAttachment) {
    if (!token) return;
    if (playingId === attachment.id) {
      audioRef.current?.pause();
      audioRef.current = null;
      setPlayingId(null);
      setPlayedSeconds(0);
      return;
    }
    try {
      const response = await apiClient.getCommunityAttachmentDownload(attachment.id, token);
      const audio = new Audio(response.url);
      audioRef.current = audio;
      setPlayingId(attachment.id);
      setPlayedSeconds(0);
      audio.ontimeupdate = () => setPlayedSeconds(audio.currentTime);
      audio.onended = () => {
        setPlayingId(null);
        setPlayedSeconds(0);
        audioRef.current = null;
      };
      await audio.play();
    } catch (cause) {
      setPlayingId(null);
      toast.show({ title: '無法播放語音', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  useEffect(() => {
    detailRef.current = detail;
  }, [detail]);

  useEffect(
    () => () => {
      audioRef.current?.pause();
    },
    [],
  );

  /* ── 衍生資料 ─────────────────────────────────────────────────────── */

  const announcements = useMemo(
    () => messages.filter((message) => message.kind === 'announcement'),
    [messages],
  );
  const studentPinCount = useMemo(() => {
    if (isTeacher || !detail) return 0;
    return detail.pins.filter(
      (pin) => pin.pinnedByUserId === currentUserId && pin.targetType === 'message',
    ).length;
  }, [currentUserId, detail, isTeacher]);

  const readOnlyReason = useMemo(() => {
    if (!detail) return undefined;
    if (detail.isClosed) return COMMUNITY_CLOSED_NOTICE;
    if (detail.mode === 'announcement' && !isTeacher) return COMMUNITY_ANNOUNCEMENT_MODE_NOTICE;
    return undefined;
  }, [detail, isTeacher]);

  /* ── 旗標關閉 ─────────────────────────────────────────────────────── */

  if (!flags.learningCommunity) {
    return (
      <RoleShell>
        <div className="grid gap-4">
          <Card>
            <h1 className="text-h2 font-bold text-text-primary">目前學校已關閉學習交流社群</h1>
            <p className="mt-2 text-body text-text-secondary">
              學校或任課教師重新開啟後即可使用。
            </p>
            {isTeacher ? (
              <div className="mt-4">
                <AppButton variant="secondary" onClick={() => navigate('/teacher/courses')}>
                  前往班級模組設定
                </AppButton>
              </div>
            ) : null}
          </Card>
        </div>
      </RoleShell>
    );
  }

  if (!enabled) {
    return (
      <RoleShell>
        <Card>
          <h1 className="text-h2 font-bold text-text-primary">目前學校已關閉學習交流社群</h1>
          <p className="mt-2 text-body text-text-secondary">
            學校或任課教師重新開啟後即可使用。
          </p>
        </Card>
      </RoleShell>
    );
  }

  /* ── 主畫面 ───────────────────────────────────────────────────────── */

  return (
    <RoleShell>
      <div className="grid gap-4 lg:grid-cols-[356px_minmax(0,1fr)]">
        <div className={cxPane(mobileView === 'list')}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-h2 font-bold text-text-primary">交流群組</h1>
            {isTeacher ? (
              <AppButton variant="outline" onClick={() => void openContactPicker()}>
                通訊錄選員建群
              </AppButton>
            ) : null}
          </div>
          <GroupListPane
            groups={groups}
            activeGroupId={activeGroupId}
            filter={filter}
            search={search}
            loading={listState === 'loading'}
            error={listError}
            onFilterChange={setFilter}
            onSearchChange={setSearch}
            onSelect={(group) => void selectGroup(group)}
            onMoveUp={(group) => void handleMove(group, 'up')}
            onMoveDown={(group) => void handleMove(group, 'down')}
            onTag={(group) => setTagTarget(group)}
            onRetry={() => void loadGroups()}
            canManageClasses={isTeacher}
            onGoToClasses={() => navigate('/teacher/sessions')}
          />
        </div>

        <div className={cxPane(mobileView === 'chat')}>
          {!detail ? (
            <div className="grid gap-3">
              {detailState === 'loading' ? <Skeleton rows={5} label="載入對話" /> : null}
              {detailError ? (
                <ErrorState title="無法載入對話" message={detailError} onRetry={() => activeGroupId && void loadDetail(activeGroupId)} />
              ) : null}
              {!activeGroupId ? (
                <EmptyState title="請從左側選擇一個課程或小組群組" description="選取後就會載入對話與檔案庫。" />
              ) : null}
            </div>
          ) : (
            <div className="flex min-w-0 flex-col gap-3">
              <ChatHeader
                group={detail}
                canManage={isTeacher}
                onBack={() => setMobileView('list')}
                onEditCloseAt={() => setCloseTimeOpen(true)}
                onStartClass={() => setStartClassOpen(true)}
                onPublishAnnouncement={() => setAnnouncementOpen(true)}
                onToggleMode={() => void handleToggleMode()}
                socketStatus={socketStatus}
              />

              <ChatSubtabs
                active={subtab}
                fileCount={files.length}
                announcementCount={null}
                onChange={setSubtab}
              />

              <PinnedStack
                pinnedAnnouncement={detail.pinnedAnnouncement}
                pins={detail.pins}
                messages={messages}
                currentUserId={currentUserId}
                canManage={isTeacher}
                onRevoke={(pin) => void handleRevokePin(pin)}
                onShowAnnouncements={() => setSubtab('announcements')}
              />

              {subtab === 'chat' ? (
                <div className="grid gap-3">
                  {messageError ? (
                    <ErrorState
                      title="無法載入對話"
                      message={messageError}
                      onRetry={() => activeGroupId && void loadMessages(activeGroupId)}
                    />
                  ) : null}
                  <MessageList
                    messages={messages}
                    currentUserId={currentUserId}
                    canManage={isTeacher}
                    hasMore={hasMoreMessages}
                    loadingOlder={loadingOlder}
                    onLoadOlder={() => {
                      if (!activeGroupId) return;
                      setLoadingOlder(true);
                      const oldest = messages[0];
                      void apiClient
                        .listCommunityMessages(
                          activeGroupId,
                          { before: oldest?.createdAt, limit: PAGE_SIZE },
                          token,
                        )
                        .then((result) => {
                          setMessages((current) => [...(result.messages ?? []), ...current]);
                          setHasMoreMessages(Boolean(result.hasMore));
                        })
                        .catch((cause) => setMessageError(getErrorMessage(cause)))
                        .finally(() => setLoadingOlder(false));
                    }}
                    onPin={(message) => void handlePin(message)}
                    onUnpin={(message) => void handleUnpin(message)}
                    onEdit={(message) => setEditMessage(message)}
                    onRecall={(message) => setConfirmAction({ kind: 'recall', message })}
                    onRemove={(message) => setConfirmAction({ kind: 'remove', message })}
                    onLongPress={(message) => void handlePin(message)}
                    onPlayVoice={(attachment) => void toggleVoice(attachment)}
                    onDownload={(attachment) => void downloadAttachment(attachment)}
                    studentPinCount={studentPinCount}
                    playingAttachmentId={playingId}
                    playedSeconds={playedSeconds}
                  />

                  {composerError ? (
                    <p role="alert" className="text-body text-accent-warn">
                      {composerError}
                    </p>
                  ) : null}

                  <ChatComposer
                    disabled={Boolean(readOnlyReason)}
                    disabledReason={readOnlyReason}
                    recording={recording}
                    onSend={(content) => void sendMessage(content)}
                    onAttachRequest={() => setUploadOpen(true)}
                    onVoiceStart={() => setRecording(true)}
                    onRecordingCancel={() => setRecording(false)}
                    onRecordingSubmit={(blob, durationMs) => void handleVoiceSubmit(blob, durationMs)}
                  />
                  {uploading ? (
                    <p className="text-meta text-text-secondary" role="status">
                      檔案上傳中，通過安全掃描後會出現在對話與檔案庫。
                    </p>
                  ) : null}
                </div>
              ) : null}

              {subtab === 'files' ? (
                <FileLibraryPanel
                  files={files}
                  loading={filesState === 'loading'}
                  error={filesError}
                  hasMore={hasMoreFiles}
                  loadingMore={loadingMoreFiles}
                  onLoadMore={() => {
                    if (!activeGroupId) return;
                    setLoadingMoreFiles(true);
                    // 分頁游標：以最後一筆的 createdAt 作為 before，避免重複載入同一頁。
                    const oldest = files[files.length - 1];
                    void apiClient
                      .listCommunityFiles(
                        activeGroupId,
                        {
                          limit: PAGE_SIZE,
                          ...(oldest ? { before: oldest.createdAt } : {}),
                        },
                        token,
                      )
                      .then((result) => {
                        setFiles((current) => [...current, ...(result.files ?? [])]);
                        setHasMoreFiles(Boolean(result.hasMore));
                      })
                      .catch((cause) => setFilesError(getErrorMessage(cause)))
                      .finally(() => setLoadingMoreFiles(false));
                  }}
                  onDownload={(attachment) => void downloadAttachment(attachment)}
                  onRetry={() => activeGroupId && void loadFiles(activeGroupId)}
                />
              ) : null}

              {subtab === 'announcements' ? (
                <AnnouncementHistoryPanel announcements={announcements} />
              ) : null}
            </div>
          )}
        </div>
      </div>

      {/* 學生：student_group_start 開啟時才出現發起小組討論入口 */}
      {!isTeacher && flags.studentGroupStart ? (
        <div className="mt-4">
          <Card>
            <h2 className="text-h2 font-bold text-text-primary">發起同班小組討論</h2>
            <p className="mt-1 text-body text-text-secondary">
              僅能邀請同班同學；任課教師可檢視與協助維護秩序。
            </p>
            <div className="mt-3">
              <AppButton variant="secondary" onClick={() => void openTeamDialog()}>
                發起同班小組討論
              </AppButton>
            </div>
          </Card>
        </div>
      ) : null}

      <AttachmentUploader
        open={uploadOpen}
        onSubmit={(files) => void handleAttach(files)}
        onClose={() => setUploadOpen(false)}
      />

      <GroupTagDialog
        open={Boolean(tagTarget)}
        groupName={tagTarget?.name ?? ''}
        initialText={tagTarget?.prefs?.stickyNoteText ?? null}
        initialColor={
          isPaletteKey(tagTarget?.prefs?.stickyNoteColor)
            ? (tagTarget?.prefs?.stickyNoteColor as PaletteKey)
            : null
        }
        onSave={(text, color) => void handleSaveTag(text, color)}
        onClear={() => void handleClearTag()}
        onClose={() => setTagTarget(null)}
      />

      <ContactPickerDialog
        open={contactOpen}
        contacts={contacts}
        onCreate={(input) => void handleCreateGroup(input)}
        onClose={() => setContactOpen(false)}
      />

      <PublishAnnouncementDialog
        open={announcementOpen}
        onSubmit={(content) => void handlePublishAnnouncement(content)}
        onClose={() => setAnnouncementOpen(false)}
      />

      <StartGroupClassDialog
        open={startClassOpen}
        groupName={detail?.name ?? ''}
        onConfirm={() => void handleStartClass()}
        onClose={() => setStartClassOpen(false)}
      />

      <EditCloseTimeDialog
        open={closeTimeOpen}
        currentAutoCloseAt={detail?.autoCloseAt ?? null}
        onSubmit={(autoCloseAt) => void handleUpdateCloseTime(autoCloseAt)}
        onClose={() => setCloseTimeOpen(false)}
      />

      <EditMessageDialog
        open={Boolean(editMessage)}
        initialContent={editMessage?.content ?? ''}
        onSubmit={(content) => void handleEditMessage(content)}
        onClose={() => setEditMessage(null)}
      />

      <ConfirmMessageActionDialog
        open={Boolean(confirmAction)}
        title={confirmAction?.kind === 'remove' ? '移除訊息' : '撤回訊息'}
        description={
          confirmAction?.kind === 'remove'
            ? '移除後會保留稽核紀錄，訊息內容不再顯示。'
            : '撤回後訊息會標示為已撤回，系統保留稽核紀錄。'
        }
        confirmLabel={confirmAction?.kind === 'remove' ? '確認移除' : '確認撤回'}
        onConfirm={() => void handleConfirmAction()}
        onClose={() => setConfirmAction(null)}
      />

      <StudentCreateTeamDialog
        open={teamOpen}
        courses={myCourses}
        selectedCourseId={teamCourseId}
        classmates={classmates}
        onSelectCourse={(courseId) => void selectTeamCourse(courseId)}
        onSubmit={(input) => void handleCreateTeam(input)}
        onClose={() => setTeamOpen(false)}
      />
    </RoleShell>
  );
}

/** 單欄（<1024px）時依 data-view 顯示；lg 以上兩欄都顯示 */
function cxPane(active: boolean): string {
  return `min-w-0 ${active ? '' : 'hidden lg:block'}`;
}
