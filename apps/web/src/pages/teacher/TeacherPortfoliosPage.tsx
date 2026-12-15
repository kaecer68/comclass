import { useEffect, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type {
  AiArtifactStatus,
  AiArtifactType,
  ArtifactDetail,
  ArtifactExport,
  ArtifactExportFormat,
  SessionListItem,
} from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { SESSION_STATUS_LABELS } from '../../lib/status-labels.js';
import { RoleShell } from '../../components/RoleShell.js';
import { AppIcon } from '../../components/AppIcon.js';
import { Card, PageTitleCard, SectionHeader } from '../../components/ui/Card.js';
import { AppButton } from '../../components/ui/AppButton.js';
import { StatusPill } from '../../components/ui/Chip.js';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/StateViews.js';

const ARTIFACT_TYPE_LABELS: Record<AiArtifactType, string> = {
  portfolio_draft: '學習歷程草稿',
  rubric_assessment: 'AI 規準評量草稿',
  parent_report: '家長白話報告草稿',
};

const ARTIFACT_STATUS_LABELS: Record<AiArtifactStatus, string> = {
  draft: '草稿',
  teacher_approved: '待發布（已核准）',
  published: '已發布',
};

const STATUS_TONE: Record<AiArtifactStatus, 'neutral' | 'lock' | 'live'> = {
  draft: 'neutral',
  teacher_approved: 'lock',
  published: 'live',
};

const EXPORT_FORMATS: Array<{ value: ArtifactExportFormat; label: string }> = [
  { value: 'pdf', label: 'PDF' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'image_pack', label: '圖片包' },
  { value: 'moe_summary', label: '教育部摘要' },
];

const RUBRIC_LEVEL_LABELS: Record<string, string> = {
  emerging: '初探',
  developing: '發展中',
  proficient: '精熟',
};

const EXPORT_STATUS_LABELS: Record<ArtifactExport['status'], string> = {
  queued: '排隊中',
  processing: '處理中',
  ready: '可下載',
  failed: '失敗',
};

interface EditState {
  artifactId: string;
  artifactType: AiArtifactType;
  childDisplayName: string;
  periodLabel: string;
  weekTheme: string;
  summary: string;
  inquiryTopics: string;
  growthHighlights: string;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function splitLines(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function formatDateTime(value: string | null): string {
  if (!value) return '尚未記錄時間';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('zh-TW', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function sessionOptionLabel(session: SessionListItem): string {
  const status = SESSION_STATUS_LABELS[session.status] ?? session.status;
  const course = session.courseName ?? '未綁定班級';
  return `${session.lessonTitle}・${course}・${status}`;
}

function editStateFromArtifact(artifact: ArtifactDetail): EditState {
  const content = (artifact.content ?? {}) as Record<string, unknown>;
  return {
    artifactId: artifact.id,
    artifactType: artifact.artifactType,
    childDisplayName: asString(content.childDisplayName),
    periodLabel: asString(content.periodLabel),
    weekTheme: asString(content.weekTheme),
    summary: asString(content.summary),
    inquiryTopics: asStringArray(content.inquiryTopics).join('\n'),
    growthHighlights: asStringArray(content.growthHighlights).join('\n'),
  };
}

function buildEditedContent(
  artifact: ArtifactDetail,
  edit: EditState,
): Record<string, unknown> {
  const base = { ...((artifact.content ?? {}) as Record<string, unknown>) };
  if (artifact.artifactType === 'parent_report') {
    return {
      ...base,
      childDisplayName: edit.childDisplayName,
      periodLabel: edit.periodLabel,
      weekTheme: edit.weekTheme,
      inquiryTopics: splitLines(edit.inquiryTopics),
      growthHighlights: splitLines(edit.growthHighlights),
    };
  }
  if (artifact.artifactType === 'portfolio_draft') {
    return {
      ...base,
      summary: edit.summary,
      inquiryTopics: splitLines(edit.inquiryTopics),
    };
  }
  return { ...base, summary: edit.summary };
}

function WorkPreviewList({ works }: { works: unknown }) {
  if (!Array.isArray(works) || works.length === 0) return null;
  return (
    <div className="grid min-w-0 gap-1">
      <p className="font-semibold">代表作品</p>
      <ul className="grid min-w-0 list-disc gap-1 pl-5">
        {works.map((work, index) => {
          const record = (work ?? {}) as Record<string, unknown>;
          const title = asString(record.title) || '未命名作品';
          const excerpt = asString(record.excerpt);
          return (
            <li key={`${title}-${index}`} className="min-w-0 break-words">
              {record.kind === 'whiteboard_export' ? '［課堂共用作品］' : ''}
              {title}
              {excerpt ? `：${excerpt}` : ''}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function RubricCriteriaPreview({ criteria }: { criteria: unknown }) {
  if (!Array.isArray(criteria) || criteria.length === 0) return null;
  return (
    <ul className="grid min-w-0 gap-1.5">
      {criteria.map((criterion, index) => {
        const record = (criterion ?? {}) as Record<string, unknown>;
        const level = asString(record.descriptiveLevel);
        return (
          <li key={`${asString(record.label)}-${index}`} className="min-w-0 break-words">
            <span className="font-semibold">{asString(record.label) || '評量項目'}</span>
            {level ? `（${RUBRIC_LEVEL_LABELS[level] ?? level}）` : ''}
            {asString(record.evidence) ? `：${asString(record.evidence)}` : ''}
          </li>
        );
      })}
    </ul>
  );
}

export function TeacherPortfoliosPage() {
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [sessionsReload, setSessionsReload] = useState(0);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  const [artifacts, setArtifacts] = useState<ArtifactDetail[]>([]);
  const [artifactsLoading, setArtifactsLoading] = useState(false);
  const [artifactsError, setArtifactsError] = useState<string | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  const [editState, setEditState] = useState<EditState | null>(null);
  const [returnNotes, setReturnNotes] = useState<Record<string, string>>({});
  const [exportsByArtifact, setExportsByArtifact] = useState<Record<string, ArtifactExport[]>>({});
  const [exportsBusyId, setExportsBusyId] = useState<string | null>(null);
  const [exportsLoadingId, setExportsLoadingId] = useState<string | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let active = true;
    setSessionsLoading(true);
    setSessionsError(null);
    void apiClient
      .listSessions({}, token)
      .then((rows) => {
        if (!active) return;
        const sorted = [...rows].sort((a, b) => {
          const endedRank = (session: SessionListItem) => (session.status === 'ended' ? 0 : 1);
          const byRank = endedRank(a) - endedRank(b);
          if (byRank !== 0) return byRank;
          return (b.endedAt ?? b.startedAt ?? '').localeCompare(a.endedAt ?? a.startedAt ?? '');
        });
        setSessions(sorted);
        setSelectedSessionId((current) => current || sorted[0]?.id || '');
      })
      .catch((caught) => {
        if (active) setSessionsError(getErrorMessage(caught));
      })
      .finally(() => {
        if (active) setSessionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionsReload]);

  useEffect(() => {
    if (!selectedSessionId) {
      setArtifacts([]);
      return;
    }
    const token = getToken();
    if (!token) return;
    let active = true;
    setArtifactsLoading(true);
    setArtifactsError(null);
    setActionError(null);
    setNotice(null);
    setEditState(null);
    setExportsByArtifact({});
    void (async () => {
      try {
        const listing = await apiClient.listSessionArtifacts(selectedSessionId, token);
        const details = await Promise.all(
          listing.artifacts.map((item) => apiClient.getArtifact(item.id, token)),
        );
        if (active) setArtifacts(details);
      } catch (caught) {
        if (active) setArtifactsError(getErrorMessage(caught));
      } finally {
        if (active) setArtifactsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedSessionId, reloadToken]);

  const selectedSession = useMemo(
    () => sessions.find((session) => session.id === selectedSessionId) ?? null,
    [sessions, selectedSessionId],
  );

  const groups = useMemo(() => {
    const map = new Map<string, { studentUserId: string; studentDisplayName: string; items: ArtifactDetail[] }>();
    for (const artifact of artifacts) {
      const existing = map.get(artifact.studentUserId);
      if (existing) {
        existing.items.push(artifact);
      } else {
        map.set(artifact.studentUserId, {
          studentUserId: artifact.studentUserId,
          studentDisplayName: artifact.studentDisplayName,
          items: [artifact],
        });
      }
    }
    const order: AiArtifactType[] = ['portfolio_draft', 'rubric_assessment', 'parent_report'];
    return [...map.values()]
      .sort((a, b) => a.studentDisplayName.localeCompare(b.studentDisplayName, 'zh-TW'))
      .map((group) => ({
        ...group,
        items: [...group.items].sort(
          (a, b) => order.indexOf(a.artifactType) - order.indexOf(b.artifactType),
        ),
      }));
  }, [artifacts]);

  function replaceArtifact(updated: ArtifactDetail) {
    setArtifacts((current) => current.map((item) => (item.id === updated.id ? updated : item)));
  }

  async function handleGenerate() {
    const token = getToken();
    if (!token || !selectedSessionId) return;
    setGenerating(true);
    setActionError(null);
    setNotice(null);
    try {
      await apiClient.generateSessionPortfolio(selectedSessionId, token);
      setNotice('已送出重新產生草稿請求，系統將重新整理此課堂的草稿。');
    } catch (caught) {
      setActionError(getErrorMessage(caught));
    } finally {
      setGenerating(false);
    }
  }

  async function runMutation(
    key: string,
    action: () => Promise<ArtifactDetail>,
    success: string,
  ): Promise<boolean> {
    const token = getToken();
    if (!token) return false;
    setBusyKey(key);
    setActionError(null);
    setNotice(null);
    try {
      const updated = await action();
      replaceArtifact(updated);
      setNotice(success);
      return true;
    } catch (caught) {
      setActionError(getErrorMessage(caught));
      return false;
    } finally {
      setBusyKey(null);
    }
  }

  async function handleApprove(artifact: ArtifactDetail) {
    const token = getToken();
    if (!token) return;
    await runMutation(
      `${artifact.id}:approve`,
      () => apiClient.approveArtifact(artifact.id, token),
      '已核准，可進行發布。',
    );
  }

  async function handlePublish(artifact: ArtifactDetail) {
    const token = getToken();
    if (!token) return;
    await runMutation(
      `${artifact.id}:publish`,
      () => apiClient.publishArtifact(artifact.id, token),
      '已發布，家長與學生現在可看到此內容。',
    );
  }

  async function handleReturn(artifact: ArtifactDetail) {
    const token = getToken();
    if (!token) return;
    const note = (returnNotes[artifact.id] ?? '').trim();
    await runMutation(
      `${artifact.id}:return`,
      () => apiClient.returnArtifact(artifact.id, note || undefined, token),
      '已退回草稿。',
    );
  }

  async function handleToggleTransparency(artifact: ArtifactDetail, hidden: boolean) {
    const token = getToken();
    if (!token) return;
    // 先更新本機狀態，避免受控 checkbox 在 API 回應前被舊值重設
    setArtifacts((current) =>
      current.map((item) =>
        item.id === artifact.id ? { ...item, transparencyHidden: hidden } : item,
      ),
    );
    const ok = await runMutation(
      `${artifact.id}:transparency`,
      () => apiClient.patchArtifact(artifact.id, { transparencyHidden: hidden }, token),
      hidden ? '已隱藏家長端的 AI 協作透明度。' : '已顯示家長端的 AI 協作透明度。',
    );
    if (!ok) {
      setArtifacts((current) =>
        current.map((item) =>
          item.id === artifact.id
            ? { ...item, transparencyHidden: artifact.transparencyHidden }
            : item,
        ),
      );
    }
  }

  async function handleSaveEdit(artifact: ArtifactDetail, edit: EditState) {
    const token = getToken();
    if (!token) return;
    setBusyKey(`${artifact.id}:save`);
    setActionError(null);
    setNotice(null);
    try {
      const content = buildEditedContent(artifact, edit);
      const updated = await apiClient.patchArtifact(artifact.id, { content }, token);
      replaceArtifact(updated);
      setEditState(null);
      setNotice(
        updated.status === 'draft' && artifact.status === 'teacher_approved'
          ? '已儲存並退回草稿，需重新核准。'
          : '已儲存內容。',
      );
    } catch (caught) {
      setActionError(getErrorMessage(caught));
    } finally {
      setBusyKey(null);
    }
  }

  async function loadExports(artifactId: string) {
    const token = getToken();
    if (!token) return;
    setExportsLoadingId(artifactId);
    setActionError(null);
    try {
      const response = await apiClient.listArtifactExports(artifactId, token);
      setExportsByArtifact((current) => ({ ...current, [artifactId]: response.exports }));
    } catch (caught) {
      setActionError(getErrorMessage(caught));
    } finally {
      setExportsLoadingId(null);
    }
  }

  async function handleRequestExport(artifactId: string, format: ArtifactExportFormat) {
    const token = getToken();
    if (!token) return;
    setExportsBusyId(artifactId);
    setActionError(null);
    setNotice(null);
    try {
      await apiClient.requestArtifactExport(artifactId, format, token);
      setNotice('已送出匯出請求，完成後可在匯出紀錄下載。');
      const response = await apiClient.listArtifactExports(artifactId, token);
      setExportsByArtifact((current) => ({ ...current, [artifactId]: response.exports }));
    } catch (caught) {
      setActionError(getErrorMessage(caught));
    } finally {
      setExportsBusyId(null);
    }
  }

  async function handleDownloadExport(exportId: string) {
    const token = getToken();
    if (!token) return;
    setActionError(null);
    try {
      const result = await apiClient.downloadArtifactExport(exportId, token);
      if (result.url && typeof window !== 'undefined' && typeof window.open === 'function') {
        window.open(result.url, '_blank', 'noopener,noreferrer');
      }
      setNotice('已開啟下載連結。');
    } catch (caught) {
      setActionError(getErrorMessage(caught));
    }
  }

  return (
    <RoleShell>
      <div className="grid min-w-0 gap-4">
        <PageTitleCard
          role="teacher"
          badge="教師專屬空間"
          title="學習歷程審核"
          description="檢視每堂課的學生歷程草稿，經教師核准後才能發布給家長與學生。"
        />

        {sessionsError ? (
          <ErrorState title="載入課堂失敗" message={sessionsError} onRetry={() => setSessionsReload((value) => value + 1)} />
        ) : null}

        <Card>
          <SectionHeader title="選擇課堂" />
          {sessionsLoading ? (
            <div className="mt-3">
              <Skeleton rows={2} label="課堂載入中" />
            </div>
          ) : sessions.length === 0 ? (
            <div className="mt-3">
              <EmptyState
                title="尚無可審核的課堂"
                description="先完成一堂課並下課，系統會在課後產生學生歷程草稿。"
              />
            </div>
          ) : (
            <div className="mt-3 grid min-w-0 gap-3">
              <label htmlFor="teacher-portfolio-session" className="text-title font-semibold text-text-primary">
                課堂
              </label>
              <div className="relative min-w-0">
                <select
                  id="teacher-portfolio-session"
                  aria-label="選擇課堂"
                  title={selectedSession ? sessionOptionLabel(selectedSession) : undefined}
                  className="min-h-12 w-full min-w-0 appearance-none truncate rounded-control border border-border-control bg-surface-canvas px-3 pr-10 text-title text-text-primary"
                  value={selectedSessionId}
                  onChange={(event) => setSelectedSessionId(event.target.value)}
                >
                  {sessions.map((session) => (
                    <option key={session.id} value={session.id}>
                      {sessionOptionLabel(session)}
                    </option>
                  ))}
                </select>
                <AppIcon
                  icon={ChevronDown}
                  className="pointer-events-none absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-text-secondary"
                />
              </div>
              {selectedSession ? (
                <p className="text-body text-text-secondary">
                  狀態：{SESSION_STATUS_LABELS[selectedSession.status] ?? selectedSession.status}
                  {' · '}結束時間：{formatDateTime(selectedSession.endedAt)}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                <AppButton
                  variant="outline"
                  loading={generating}
                  disabled={!selectedSession || selectedSession.status !== 'ended' || generating}
                  onClick={() => void handleGenerate()}
                >
                  重新產生草稿
                </AppButton>
                {selectedSession && selectedSession.status !== 'ended' ? (
                  <span className="text-body text-text-secondary">課堂結束後才能重新產生草稿。</span>
                ) : null}
              </div>
            </div>
          )}
        </Card>

        {notice ? (
          <p
            role="status"
            className="rounded-card border border-border-subtle bg-surface-elevated p-4 text-title text-text-primary"
          >
            {notice}
          </p>
        ) : null}
        {actionError ? <ErrorState title="操作未完成" message={actionError} /> : null}

        {selectedSessionId ? (
          <section className="grid min-w-0 gap-3" aria-label="學生歷程草稿">
            <SectionHeader title="學生草稿" />
            {artifactsLoading ? (
              <Skeleton rows={3} label="學生草稿載入中" />
            ) : artifactsError ? (
              <ErrorState
                title="載入學生草稿失敗"
                message={artifactsError}
                onRetry={() => setReloadToken((value) => value + 1)}
              />
            ) : groups.length === 0 ? (
              <EmptyState
                title="此課堂尚未產生草稿"
                description="可先確認模組開關已開啟，再按「重新產生草稿」送出產生請求。"
              />
            ) : (
              groups.map((group) => (
                <Card key={group.studentUserId}>
                  <section aria-label={`學生 ${group.studentDisplayName}`} className="grid min-w-0 gap-3">
                    <h3 className="text-h2 font-bold text-text-primary">{group.studentDisplayName}</h3>
                    <div className="grid min-w-0 gap-3 lg:grid-cols-3">
                      {group.items.map((artifact) => {
                        const content = (artifact.content ?? {}) as Record<string, unknown>;
                        const isEditing = editState?.artifactId === artifact.id;
                        const isPublished = artifact.status === 'published';
                        const artifactExports = exportsByArtifact[artifact.id] ?? [];
                        const exportBusy = exportsBusyId === artifact.id;
                        const exportsLoading = exportsLoadingId === artifact.id;
                        const approveBusy = busyKey === `${artifact.id}:approve`;
                        const publishBusy = busyKey === `${artifact.id}:publish`;
                        const returnBusy = busyKey === `${artifact.id}:return`;
                        const saveBusy = busyKey === `${artifact.id}:save`;
                        const transparencyBusy = busyKey === `${artifact.id}:transparency`;
                        return (
                          <article
                            key={artifact.id}
                            aria-label={ARTIFACT_TYPE_LABELS[artifact.artifactType]}
                            className="grid min-w-0 content-start gap-3 rounded-tile border border-border-subtle bg-surface-canvas p-3"
                          >
                            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                              <h4 className="min-w-0 text-title font-bold text-text-primary">
                                {ARTIFACT_TYPE_LABELS[artifact.artifactType]}
                              </h4>
                              <StatusPill tone={STATUS_TONE[artifact.status]}>
                                {ARTIFACT_STATUS_LABELS[artifact.status]}
                              </StatusPill>
                            </div>

                            {artifact.generationMode === 'template_fallback' ? (
                              <p className="rounded-control bg-accent-lock-soft p-2 text-meta text-text-primary">
                                AI 暫時無法使用，已用範本產生草稿
                              </p>
                            ) : null}

                            {isEditing && editState ? (
                              <div className="grid min-w-0 gap-2">
                                {artifact.artifactType === 'parent_report' ? (
                                  <>
                                    <label className="grid gap-1 text-body font-semibold text-text-primary">
                                      孩子顯示名稱
                                      <input
                                        aria-label="孩子顯示名稱"
                                        className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary"
                                        value={editState.childDisplayName}
                                        onChange={(event) =>
                                          setEditState({ ...editState, childDisplayName: event.target.value })
                                        }
                                      />
                                    </label>
                                    <label className="grid gap-1 text-body font-semibold text-text-primary">
                                      期間標籤
                                      <input
                                        aria-label="期間標籤"
                                        className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary"
                                        value={editState.periodLabel}
                                        onChange={(event) =>
                                          setEditState({ ...editState, periodLabel: event.target.value })
                                        }
                                      />
                                    </label>
                                    <label className="grid gap-1 text-body font-semibold text-text-primary">
                                      本週探究主題
                                      <input
                                        aria-label="本週探究主題"
                                        className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary"
                                        value={editState.weekTheme}
                                        onChange={(event) =>
                                          setEditState({ ...editState, weekTheme: event.target.value })
                                        }
                                      />
                                    </label>
                                  </>
                                ) : null}
                                {artifact.artifactType !== 'rubric_assessment' ? (
                                  <label className="grid gap-1 text-body font-semibold text-text-primary">
                                    探究主題（每行一項）
                                    <textarea
                                      aria-label="探究主題（每行一項）"
                                      className="min-h-24 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated p-3 text-title text-text-primary"
                                      value={editState.inquiryTopics}
                                      onChange={(event) =>
                                        setEditState({ ...editState, inquiryTopics: event.target.value })
                                      }
                                    />
                                  </label>
                                ) : null}
                                {artifact.artifactType === 'parent_report' ? (
                                  <label className="grid gap-1 text-body font-semibold text-text-primary">
                                    進步亮點（每行一項）
                                    <textarea
                                      aria-label="進步亮點（每行一項）"
                                      className="min-h-24 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated p-3 text-title text-text-primary"
                                      value={editState.growthHighlights}
                                      onChange={(event) =>
                                        setEditState({ ...editState, growthHighlights: event.target.value })
                                      }
                                    />
                                  </label>
                                ) : (
                                  <label className="grid gap-1 text-body font-semibold text-text-primary">
                                    摘要
                                    <textarea
                                      aria-label="摘要"
                                      className="min-h-24 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated p-3 text-title text-text-primary"
                                      value={editState.summary}
                                      onChange={(event) =>
                                        setEditState({ ...editState, summary: event.target.value })
                                      }
                                    />
                                  </label>
                                )}
                                {artifact.status === 'teacher_approved' ? (
                                  <p className="text-meta text-text-secondary">
                                    儲存後將退回草稿重新核准
                                  </p>
                                ) : null}
                                <div className="flex flex-wrap gap-2">
                                  <AppButton
                                    variant="primary"
                                    role="teacher"
                                    loading={saveBusy}
                                    onClick={() => void handleSaveEdit(artifact, editState)}
                                  >
                                    儲存
                                  </AppButton>
                                  <AppButton variant="ghost" onClick={() => setEditState(null)}>
                                    取消
                                  </AppButton>
                                </div>
                              </div>
                            ) : (
                              <div className="grid min-w-0 gap-2 text-body text-text-primary">
                                {artifact.artifactType === 'parent_report' ? (
                                  <>
                                    <p className="break-words">
                                      孩子：{asString(content.childDisplayName) || '學生'}（
                                      {asString(content.periodLabel) || '本週'}）
                                    </p>
                                    <p className="break-words">本週探究主題：{asString(content.weekTheme)}</p>
                                    <p className="break-words">
                                      探究主題：{asStringArray(content.inquiryTopics).join('、') || '尚未填寫'}
                                    </p>
                                    <p className="break-words">
                                      進步亮點：{asStringArray(content.growthHighlights).join('、') || '尚未填寫'}
                                    </p>
                                    <WorkPreviewList works={content.representativeWorks} />
                                  </>
                                ) : null}
                                {artifact.artifactType === 'portfolio_draft' ? (
                                  <>
                                    <p className="break-words">標題：{asString(content.title)}</p>
                                    <p className="break-words">教案：{asString(content.lessonTitle)}</p>
                                    <p className="break-words">摘要：{asString(content.summary)}</p>
                                    <p className="break-words">
                                      探究主題：{asStringArray(content.inquiryTopics).join('、') || '尚未填寫'}
                                    </p>
                                    <WorkPreviewList works={content.representativeWorks} />
                                  </>
                                ) : null}
                                {artifact.artifactType === 'rubric_assessment' ? (
                                  <>
                                    <p className="break-words">摘要：{asString(content.summary)}</p>
                                    <RubricCriteriaPreview criteria={content.criteria} />
                                  </>
                                ) : null}
                              </div>
                            )}

                            {artifact.transparency ? (
                              <div className="grid min-w-0 gap-1 rounded-control bg-surface-panel p-2 text-meta text-text-primary">
                                <p className="font-bold">AI 協作透明度</p>
                                <p>
                                  對話次數 {artifact.transparency.aiDialogueCount}／被引導次數{' '}
                                  {artifact.transparency.guidedCount}／自主修改次數{' '}
                                  {artifact.transparency.selfRevisionCount}
                                </p>
                                <p className="break-words">{artifact.transparency.explanations.dialogue}</p>
                                <p className="break-words">{artifact.transparency.explanations.guided}</p>
                                <p className="break-words">{artifact.transparency.explanations.revision}</p>
                              </div>
                            ) : null}

                            {artifact.artifactType === 'parent_report' ? (
                              isPublished ? (
                                <p className="text-meta text-text-secondary">
                                  已發布內容不可修改；透明度目前{artifact.transparencyHidden ? '已隱藏' : '顯示中'}。
                                </p>
                              ) : (
                                <label className="flex min-h-12 items-center gap-2 text-body text-text-primary">
                                  <input
                                    type="checkbox"
                                    className="h-5 w-5"
                                    checked={artifact.transparencyHidden}
                                    disabled={transparencyBusy}
                                    onChange={(event) =>
                                      void handleToggleTransparency(artifact, event.target.checked)
                                    }
                                  />
                                  隱藏透明度指標
                                </label>
                              )
                            ) : null}

                            {!isEditing ? (
                              <div className="flex flex-wrap gap-2">
                                {artifact.status === 'draft' ? (
                                  <AppButton
                                    variant="primary"
                                    role="teacher"
                                    loading={approveBusy}
                                    onClick={() => void handleApprove(artifact)}
                                  >
                                    核准
                                  </AppButton>
                                ) : null}
                                {artifact.status === 'teacher_approved' ? (
                                  <AppButton
                                    variant="primary"
                                    role="teacher"
                                    loading={publishBusy}
                                    onClick={() => void handlePublish(artifact)}
                                  >
                                    發布
                                  </AppButton>
                                ) : null}
                                {!isPublished ? (
                                  <AppButton
                                    variant="outline"
                                    onClick={() => setEditState(editStateFromArtifact(artifact))}
                                  >
                                    編輯
                                  </AppButton>
                                ) : null}
                                {artifact.status === 'teacher_approved' ? (
                                  <>
                                    <input
                                      aria-label="退回原因"
                                      placeholder="退回原因（選填）"
                                      className="min-h-12 min-w-0 flex-1 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary"
                                      value={returnNotes[artifact.id] ?? ''}
                                      onChange={(event) =>
                                        setReturnNotes((current) => ({
                                          ...current,
                                          [artifact.id]: event.target.value,
                                        }))
                                      }
                                    />
                                    <AppButton
                                      variant="outline"
                                      loading={returnBusy}
                                      onClick={() => void handleReturn(artifact)}
                                    >
                                      退回
                                    </AppButton>
                                  </>
                                ) : null}
                              </div>
                            ) : null}

                            {isPublished ? (
                              <p className="text-meta text-text-secondary">
                                已發布內容為固定版本，不可再編輯或退回。
                              </p>
                            ) : null}

                            <div className="flex flex-wrap gap-2">
                              {EXPORT_FORMATS.map((format) => (
                                <AppButton
                                  key={format.value}
                                  variant="outline"
                                  disabled={exportBusy}
                                  onClick={() => void handleRequestExport(artifact.id, format.value)}
                                >
                                  匯出 {format.label}
                                </AppButton>
                              ))}
                              <AppButton
                                variant="outline"
                                loading={exportsLoading}
                                onClick={() => void loadExports(artifact.id)}
                              >
                                匯出紀錄
                              </AppButton>
                            </div>

                            {artifactExports.length > 0 ? (
                              <ul className="grid min-w-0 gap-2">
                                {artifactExports.map((item) => (
                                  <li
                                    key={item.id}
                                    className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-control bg-surface-panel p-2 text-meta text-text-primary"
                                  >
                                    <span className="min-w-0 break-words">
                                      {EXPORT_FORMATS.find((format) => format.value === item.format)?.label ??
                                        item.format}
                                      ：{EXPORT_STATUS_LABELS[item.status] ?? item.status}
                                    </span>
                                    {item.status === 'ready' ? (
                                      <AppButton
                                        variant="outline"
                                        onClick={() => void handleDownloadExport(item.id)}
                                      >
                                        下載
                                      </AppButton>
                                    ) : null}
                                  </li>
                                ))}
                              </ul>
                            ) : null}
                          </article>
                        );
                      })}
                    </div>
                  </section>
                </Card>
              ))
            )}
          </section>
        ) : null}
      </div>
    </RoleShell>
  );
}
