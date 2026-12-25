import { useEffect, useMemo, useState } from 'react';
import type { DragEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, useToast } from '@comclass/ui';
import { LessonASTSchema } from '@comclass/contracts';
import type {
  CommunityGroup,
  CommunityMessage,
  Lesson,
  LessonBlock,
  LessonPhase,
  QuizBlock,
} from '@comclass/contracts';
import { RoleShell } from '../../components/RoleShell.js';
import { Card, PageTitleCard, SectionHeader } from '../../components/ui/Card.js';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { hubApi, type HubResourceRecord } from '../../lib/hub-api-client.js';
import { uuidv7 } from '../../lib/ws-client.js';

const SUBJECTS = ['國語文', '英文', '數學', '自然科學', '社會', '探究與實作', '綜合'];
const GRADE_BANDS = ['國小', '國中', '高中', '高職'];
const PHASES: Array<{ value: LessonPhase; label: string }> = [
  { value: 'pre_class', label: '課前預習' },
  { value: 'in_class', label: '課中互動' },
  { value: 'post_class', label: '課後延伸' },
];
const LICENSE_LABELS: Record<string, string> = {
  cc_by: 'CC BY',
  cc_by_sa: 'CC BY-SA',
  cc_by_nc_sa: 'CC BY-NC-SA',
  cc0: 'CC0',
  all_rights_reserved: '保留所有權利',
  external_embed_only: '僅外部連結',
};
const BLOCK_TYPE_LABELS: Record<string, string> = {
  presentation: '講述投影',
  media_intro: '前導影音',
  inquiry_task: '探究任務',
  whiteboard: '共筆白板',
  quiz: '即時測驗',
  reflection: '反思總結',
  field_mission: '外景任務',
  external_embed: '外部嵌入',
};

function makeQuizQuestion(): QuizBlock['payload']['questions'][number] {
  return {
    id: uuidv7(),
    kind: 'single_choice',
    prompt: '請輸入題目',
    options: ['選項 A', '選項 B'],
    correctIndex: 0,
  };
}

function createBlock(type: LessonBlock['type']): LessonBlock {
  switch (type) {
    case 'presentation':
      return {
        id: uuidv7(),
        type: 'presentation',
        phase: 'in_class',
        order: 0,
        title: '講述投影',
        curriculumCodes: [],
        payload: {
          slides: [{ id: uuidv7(), title: '投影片標題', markdown: '輸入授課內容' }],
        },
      };
    case 'media_intro':
      return {
        id: uuidv7(),
        type: 'media_intro',
        phase: 'pre_class',
        order: 0,
        title: '前導影音',
        curriculumCodes: [],
        payload: {
          provider: 'youtube',
          mediaUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
          checkpoints: [],
        },
      };
    case 'inquiry_task':
      return {
        id: uuidv7(),
        type: 'inquiry_task',
        phase: 'in_class',
        order: 0,
        title: '探究任務',
        curriculumCodes: [],
        payload: {
          prompt: '請輸入探究問題',
          tiers: {
            scaffold: '提供步驟提示',
            standard: '標準任務說明',
            challenge: '進階挑戰',
          },
        },
      };
    case 'whiteboard':
      return {
        id: uuidv7(),
        type: 'whiteboard',
        phase: 'in_class',
        order: 0,
        title: '共筆白板',
        curriculumCodes: [],
        payload: { mode: 'class' },
      };
    case 'quiz':
      return {
        id: uuidv7(),
        type: 'quiz',
        phase: 'in_class',
        order: 0,
        title: '即時測驗',
        curriculumCodes: [],
        payload: {
          showResultAfterSubmit: true,
          questions: [makeQuizQuestion()],
        },
      };
    case 'reflection':
      return {
        id: uuidv7(),
        type: 'reflection',
        phase: 'post_class',
        order: 0,
        title: '反思總結',
        curriculumCodes: [],
        payload: {
          prompts: ['今天學到最重要的一件事是什麼？'],
          aiSocraticEnabled: false,
          includeInPortfolio: true,
        },
      };
    default:
      return {
        id: uuidv7(),
        type: 'presentation',
        phase: 'in_class',
        order: 0,
        title: '講述投影',
        curriculumCodes: [],
        payload: {
          slides: [{ id: uuidv7(), title: '投影片標題', markdown: '輸入授課內容' }],
        },
      };
  }
}

const QUICK_BLOCK_TYPES: Array<{ type: LessonBlock['type']; label: string }> = [
  { type: 'presentation', label: '講述投影' },
  { type: 'media_intro', label: '前導影音' },
  { type: 'inquiry_task', label: '探究任務' },
  { type: 'whiteboard', label: '共筆白板' },
  { type: 'quiz', label: '即時測驗' },
  { type: 'reflection', label: '反思總結' },
];

function withOrder(blocks: LessonBlock[]): LessonBlock[] {
  return blocks.map((block, order) => ({ ...block, order }));
}

function formatMessageTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' });
}

export function TeacherCoPrepPage() {
  const { lessonId: routeLessonId } = useParams<{ lessonId?: string }>();
  const navigate = useNavigate();
  const toast = useToast();

  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(
    routeLessonId ?? null,
  );
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('自然科學');
  const [gradeBand, setGradeBand] = useState('國中');
  const [blocks, setBlocks] = useState<LessonBlock[]>([]);
  const [loadingLessons, setLoadingLessons] = useState(false);
  const [lessonLoadError, setLessonLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const [videoStripOpen, setVideoStripOpen] = useState(true);
  const [groupStateReady, setGroupStateReady] = useState(false);
  const [groups, setGroups] = useState<CommunityGroup[]>([]);
  const [groupsUnavailable, setGroupsUnavailable] = useState(false);
  const [activeGroupId, setActiveGroupId] = useState('');
  const [messages, setMessages] = useState<CommunityMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesUnavailable, setMessagesUnavailable] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [messageSending, setMessageSending] = useState(false);
  const [startingClass, setStartingClass] = useState(false);

  const [hubResources, setHubResources] = useState<HubResourceRecord[]>([]);
  const [hubLoading, setHubLoading] = useState(true);
  const [hubUnavailable, setHubUnavailable] = useState(false);
  const [forkingId, setForkingId] = useState<string | null>(null);

  const subjectOptions = useMemo(
    () => (subject && !SUBJECTS.includes(subject) ? [...SUBJECTS, subject] : SUBJECTS),
    [subject],
  );
  const gradeOptions = useMemo(
    () => (gradeBand && !GRADE_BANDS.includes(gradeBand) ? [...GRADE_BANDS, gradeBand] : GRADE_BANDS),
    [gradeBand],
  );

  function applyLesson(lesson: Lesson) {
    setSelectedLessonId(lesson.id);
    setTitle(lesson.title);
    setSubject(lesson.subject);
    setGradeBand(lesson.gradeBand);
    const cloned = structuredClone(lesson.ast?.blocks ?? []) as LessonBlock[];
    setBlocks(withOrder(cloned));
  }

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let cancelled = false;
    setLoadingLessons(true);
    setLessonLoadError(null);
    void apiClient
      .listLessons(token)
      .then(async (rows) => {
        if (cancelled) return;
        const list = Array.isArray(rows) ? rows : [];
        setLessons(list);
        if (!routeLessonId) return;
        const found = list.find((lesson) => lesson.id === routeLessonId);
        if (found) {
          applyLesson(found);
          return;
        }
        try {
          const fetched = await apiClient.getLesson(routeLessonId, token);
          if (!cancelled && fetched) applyLesson(fetched);
        } catch {
          if (!cancelled) setLessonLoadError('指定的教案暫時無法載入。');
        }
      })
      .catch(() => {
        if (!cancelled) setLessonLoadError('校內教案暫時無法載入，仍可建立新的共備教案。');
      })
      .finally(() => {
        if (!cancelled) setLoadingLessons(false);
      });
    return () => {
      cancelled = true;
    };
  }, [routeLessonId]);

  useEffect(() => {
    let cancelled = false;
    setHubLoading(true);
    void hubApi
      .listResources({ limit: 6 })
      .then((response) => {
        if (cancelled) return;
        if (!response || !Array.isArray(response.items)) {
          setHubResources([]);
          setHubUnavailable(true);
          return;
        }
        setHubResources(response.items);
        setHubUnavailable(false);
      })
      .catch(() => {
        if (!cancelled) {
          setHubResources([]);
          setHubUnavailable(true);
        }
      })
      .finally(() => {
        if (!cancelled) setHubLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setGroupStateReady(true);
      setGroupsUnavailable(true);
      return;
    }
    let cancelled = false;
    void apiClient
      .listCommunityGroups(token)
      .then((response) => {
        if (cancelled) return;
        const list = Array.isArray(response?.groups) ? response.groups : [];
        if (!response || response.enabled === false || list.length === 0) {
          setGroups([]);
          setGroupsUnavailable(true);
          setActiveGroupId('');
          return;
        }
        setGroups(list);
        setGroupsUnavailable(false);
        setActiveGroupId((current) =>
          current && list.some((group) => group.id === current) ? current : list[0]!.id,
        );
      })
      .catch(() => {
        if (cancelled) return;
        setGroups([]);
        setGroupsUnavailable(true);
        setActiveGroupId('');
      })
      .finally(() => {
        if (!cancelled) setGroupStateReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!token || !activeGroupId) {
      setMessages([]);
      setMessagesUnavailable(false);
      return;
    }
    let cancelled = false;
    setMessagesLoading(true);
    setMessagesUnavailable(false);
    void apiClient
      .listCommunityMessages(activeGroupId, {}, token)
      .then((response) => {
        if (cancelled) return;
        const list = Array.isArray(response?.messages) ? response.messages : [];
        setMessages(list.slice(-5));
      })
      .catch(() => {
        if (cancelled) return;
        setMessages([]);
        setMessagesUnavailable(true);
      })
      .finally(() => {
        if (!cancelled) setMessagesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeGroupId]);

  function startNewPrep() {
    setSelectedLessonId(null);
    setTitle('');
    setSubject('自然科學');
    setGradeBand('國中');
    setBlocks([]);
    setLessonLoadError(null);
  }

  function handleSelectLesson(id: string) {
    if (!id) {
      startNewPrep();
      return;
    }
    setSelectedLessonId(id);
    const found = lessons.find((lesson) => lesson.id === id);
    if (found) applyLesson(found);
  }

  function addBlock(type: LessonBlock['type']) {
    setBlocks((current) => withOrder([...current, createBlock(type)]));
  }

  function moveBlockByIndex(from: number, to: number) {
    setBlocks((current) => {
      if (from < 0 || from >= current.length || to < 0 || to >= current.length || from === to) {
        return current;
      }
      const next = [...current];
      const [moved] = next.splice(from, 1);
      if (!moved) return current;
      next.splice(to, 0, moved);
      return withOrder(next);
    });
  }

  function moveBlock(id: string, direction: -1 | 1) {
    setBlocks((current) => {
      const index = current.findIndex((block) => block.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(index, 1);
      if (!moved) return current;
      next.splice(target, 0, moved);
      return withOrder(next);
    });
  }

  function removeBlock(id: string) {
    setBlocks((current) => withOrder(current.filter((block) => block.id !== id)));
  }

  function updateBlock(id: string, updater: (block: LessonBlock) => LessonBlock) {
    setBlocks((current) =>
      current.map((block) => (block.id === id ? updater(block) : block)),
    );
  }

  function updateBlockContent(id: string, value: string) {
    updateBlock(id, (block) => {
      if (block.type === 'presentation') {
        const slides =
          block.payload.slides.length > 0
            ? block.payload.slides
            : [{ id: uuidv7(), title: block.title || '投影片標題', markdown: '' }];
        const first = { ...slides[0]!, markdown: value };
        return { ...block, payload: { ...block.payload, slides: [first, ...slides.slice(1)] } };
      }
      if (block.type === 'inquiry_task') {
        return { ...block, payload: { ...block.payload, prompt: value } };
      }
      if (block.type === 'quiz') {
        const questions = block.payload.questions;
        if (questions.length === 0) {
          return {
            ...block,
            payload: {
              ...block.payload,
              questions: [{ ...makeQuizQuestion(), prompt: value }],
            },
          };
        }
        const first = questions[0]!;
        const nextFirst =
          first.kind === 'single_choice'
            ? { ...first, prompt: value }
            : first.kind === 'multi_choice'
              ? { ...first, prompt: value }
              : { ...first, prompt: value };
        return {
          ...block,
          payload: { ...block.payload, questions: [nextFirst, ...questions.slice(1)] },
        };
      }
      if (block.type === 'reflection') {
        const prompts =
          block.payload.prompts.length > 0 ? [...block.payload.prompts] : [value];
        prompts[0] = value;
        return { ...block, payload: { ...block.payload, prompts } };
      }
      return block;
    });
  }

  function blockContentLabel(type: LessonBlock['type']): string | null {
    if (type === 'presentation') return '投影片正文';
    if (type === 'inquiry_task') return '探究提示';
    if (type === 'quiz') return '第一題題目';
    if (type === 'reflection') return '反思問題';
    return null;
  }

  function blockContentValue(block: LessonBlock): string {
    if (block.type === 'presentation') return block.payload.slides[0]?.markdown ?? '';
    if (block.type === 'inquiry_task') return block.payload.prompt;
    if (block.type === 'quiz') return block.payload.questions[0]?.prompt ?? '';
    if (block.type === 'reflection') return block.payload.prompts[0] ?? '';
    return '';
  }

  function handleDragStart(index: number, event: DragEvent<HTMLLIElement>) {
    setDragIndex(index);
    event.dataTransfer?.setData('text/plain', String(index));
  }

  function handleDrop(targetIndex: number, event: DragEvent<HTMLLIElement>) {
    event.preventDefault();
    const raw = event.dataTransfer?.getData('text/plain');
    const parsed = raw ? Number(raw) : Number.NaN;
    const from = dragIndex ?? (Number.isInteger(parsed) ? parsed : null);
    if (from !== null) moveBlockByIndex(from, targetIndex);
    setDragIndex(null);
  }

  async function reloadLessonsAndSelect(lessonId: string) {
    const token = getToken();
    if (!token) return;
    const rows = await apiClient.listLessons(token);
    const list = Array.isArray(rows) ? rows : [];
    setLessons(list);
    const target = list.find((lesson) => lesson.id === lessonId);
    if (target) {
      applyLesson(target);
      return;
    }
    try {
      const fetched = await apiClient.getLesson(lessonId, token);
      if (fetched) {
        applyLesson(fetched);
        return;
      }
    } catch {
      // 清單尚未更新時仍可切換到新教案識別碼。
    }
    setSelectedLessonId(lessonId);
  }

  async function forkHubResource(resource: HubResourceRecord) {
    if (!resource.latestVersionId || forkingId) return;
    setForkingId(resource.id);
    try {
      const result = await hubApi.bridgeFork({ hubVersionId: resource.latestVersionId });
      await reloadLessonsAndSelect(result.lessonId);
      toast.show({
        title: '已二創匯入校內教案',
        description: `已載入「${result.title ?? resource.title}」`,
        variant: 'success',
      });
    } catch (cause) {
      toast.show({
        title: '二創匯入失敗',
        description: getErrorMessage(cause),
        variant: 'error',
      });
    } finally {
      setForkingId(null);
    }
  }

  async function savePrepLesson() {
    const token = getToken();
    if (!token || saving) return;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      toast.show({ title: '請輸入共備教案標題', variant: 'error' });
      return;
    }
    const ordered = withOrder(blocks);
    const parsed = LessonASTSchema.safeParse({ schemaVersion: 1, blocks: ordered });
    if (!parsed.success) {
      toast.show({
        title: '請檢查教案模組內容',
        description: '部分模組欄位尚未填完整。',
        variant: 'error',
      });
      return;
    }
    const payload = {
      title: trimmedTitle,
      subject,
      gradeBand,
      visibility: 'private' as const,
      contentLicense: 'cc_by_sa' as const,
      ast: parsed.data,
    };
    setSaving(true);
    try {
      if (selectedLessonId) {
        const updated = await apiClient.updateLesson(selectedLessonId, payload, token);
        setLessons((current) =>
          current.map((lesson) =>
            lesson.id === selectedLessonId
              ? {
                  ...lesson,
                  title: updated?.title ?? trimmedTitle,
                  subject,
                  gradeBand,
                  ast: parsed.data,
                }
              : lesson,
          ),
        );
        toast.show({ title: '共備教案已儲存', variant: 'success' });
      } else {
        const created = await apiClient.createLesson(payload);
        const createdId = created.id;
        const now = new Date().toISOString();
        setSelectedLessonId(createdId);
        setLessons((current) => {
          const synthetic: Lesson = {
            id: createdId,
            orgId: '',
            authorId: '',
            title: trimmedTitle,
            subject,
            gradeBand,
            visibility: 'private',
            contentLicense: 'cc_by_sa',
            version: 1,
            ast: parsed.data,
            forkedFromId: null,
            createdAt: now,
            updatedAt: now,
          };
          return [...current.filter((lesson) => lesson.id !== createdId), synthetic];
        });
        toast.show({ title: '共備教案已建立', variant: 'success' });
      }
    } catch (cause) {
      toast.show({
        title: '儲存共備教案失敗',
        description: getErrorMessage(cause),
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  }

  async function sendMessage() {
    const token = getToken();
    const content = messageText.trim();
    if (!token || !activeGroupId || !content || messageSending) return;
    setMessageSending(true);
    try {
      const created = await apiClient.createCommunityMessage(
        activeGroupId,
        { clientMutationId: uuidv7(), content },
        token,
      );
      setMessageText('');
      if (created?.id) {
        setMessages((current) =>
          [...current.filter((item) => item.id !== created.id), created].slice(-5),
        );
      } else {
        const response = await apiClient.listCommunityMessages(activeGroupId, {}, token);
        const list = Array.isArray(response?.messages) ? response.messages : [];
        setMessages(list.slice(-5));
      }
    } catch (cause) {
      toast.show({
        title: '傳送共備訊息失敗',
        description: getErrorMessage(cause),
        variant: 'error',
      });
    } finally {
      setMessageSending(false);
    }
  }

  async function startVideoRoom() {
    const token = getToken();
    if (!token || !activeGroupId || startingClass) return;
    setStartingClass(true);
    try {
      const response = await apiClient.startCommunityClass(activeGroupId, token);
      sessionStorage.setItem(
        `comclass.lead.${response.sessionId}`,
        JSON.stringify({
          token: response.wsToken,
          deliveryMode: response.deliveryMode,
          ...(response.auditCode ? { auditCode: response.auditCode } : {}),
        }),
      );
      navigate(`/sessions/${response.sessionId}/lead`);
    } catch (cause) {
      toast.show({
        title: '無法開啟共備視訊室',
        description: getErrorMessage(cause),
        variant: 'error',
      });
    } finally {
      setStartingClass(false);
    }
  }

  return (
    <RoleShell>
      <div className="grid gap-4">
        <PageTitleCard
          role="teacher"
          badge="課後共備"
          title="課後居家遠距共備室"
          description="下班與假日在家也能安心備課：拖曳重組模組化教案、一鍵帶入 Learn Hub 活教案二創，並在右側與共備夥伴即時協作。"
        />

        <div
          className={
            videoStripOpen
              ? 'grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]'
              : 'grid min-w-0 grid-cols-1 gap-4'
          }
        >
          <div className="grid min-w-0 content-start gap-4">
            <Card className="grid gap-3">
              <SectionHeader title="共備教案二創畫布" />
              <div className="flex flex-wrap items-end gap-2">
                <label className="grid min-w-[240px] flex-1 gap-1 text-body font-semibold text-text-primary">
                  選擇校內既有教案
                  <select
                    aria-label="選擇校內既有教案"
                    className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-canvas px-3 text-title"
                    value={selectedLessonId ?? ''}
                    onChange={(event) => handleSelectLesson(event.target.value)}
                  >
                    <option value="">新建共備教案</option>
                    {lessons.map((lesson) => (
                      <option key={lesson.id} value={lesson.id}>
                        {lesson.title}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  variant="secondary"
                  className="min-h-12"
                  onClick={startNewPrep}
                >
                  建立新共備教案
                </Button>
                <Button
                  variant="secondary"
                  className="min-h-12"
                  onClick={() => setVideoStripOpen((current) => !current)}
                >
                  {videoStripOpen ? '收折共備視訊條' : '展開共備視訊條'}
                </Button>
              </div>

              {loadingLessons ? (
                <p className="text-body text-text-secondary">校內教案載入中…</p>
              ) : null}
              {lessonLoadError ? (
                <p role="alert" className="rounded-tile bg-accent-warn-soft px-3 py-2 text-body font-semibold text-accent-warn">
                  {lessonLoadError}
                </p>
              ) : null}

              <div className="grid gap-3 md:grid-cols-3">
                <label className="grid gap-1 text-body font-semibold text-text-primary">
                  教案標題
                  <input
                    className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas px-3 text-title"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    placeholder="例如：潮間帶探究共備"
                  />
                </label>
                <label className="grid gap-1 text-body font-semibold text-text-primary">
                  學科
                  <select
                    className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas px-3 text-title"
                    value={subject}
                    onChange={(event) => setSubject(event.target.value)}
                  >
                    {subjectOptions.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-body font-semibold text-text-primary">
                  年段
                  <select
                    className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas px-3 text-title"
                    value={gradeBand}
                    onChange={(event) => setGradeBand(event.target.value)}
                  >
                    {gradeOptions.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-meta text-text-secondary">
                  {selectedLessonId ? '正在編輯既有校內教案' : '新共備教案（尚未儲存）'}
                </p>
                <Button
                  className="min-h-12"
                  disabled={saving}
                  onClick={() => void savePrepLesson()}
                >
                  {saving ? '儲存中…' : '儲存共備教案'}
                </Button>
              </div>
            </Card>

            <Card className="grid gap-3">
              <SectionHeader
                title="Learn Hub 活教案二創"
                action={
                  <span className="text-meta text-text-secondary">一鍵帶入校內繼續改編</span>
                }
              />
              {hubLoading ? (
                <p className="text-body text-text-secondary">活教案載入中…</p>
              ) : null}
              {!hubLoading && hubUnavailable ? (
                <p className="text-body text-text-secondary">
                  Learn Hub 活教案暫時無法載入，仍可正常編輯校內教案。
                </p>
              ) : null}
              {!hubLoading && !hubUnavailable && hubResources.length === 0 ? (
                <p className="text-body text-text-secondary">目前尚無可二創的公開活教案。</p>
              ) : null}
              {!hubLoading && !hubUnavailable && hubResources.length > 0 ? (
                <ul className="grid gap-2 md:grid-cols-2">
                  {hubResources.map((resource) => {
                    const canImport = Boolean(resource.latestVersionId);
                    return (
                      <li
                        key={resource.id}
                        data-testid={`hub-resource-${resource.id}`}
                        className="grid gap-2 rounded-tile border border-border-subtle bg-surface-panel p-3"
                      >
                        <div className="min-w-0">
                          <p className="text-title font-bold text-text-primary">{resource.title}</p>
                          <p className="text-meta text-text-secondary">
                            {resource.subject || '未分類'}・{resource.gradeBand || '全年段'}・
                            {LICENSE_LABELS[resource.licenseType] ?? resource.licenseType}
                          </p>
                        </div>
                        {!canImport ? (
                          <p className="text-meta text-text-secondary">此資源尚無可用版本，暫不可匯入。</p>
                        ) : null}
                        <Button
                          variant="secondary"
                          className="min-h-12"
                          disabled={!canImport || forkingId !== null}
                          onClick={() => void forkHubResource(resource)}
                        >
                          {forkingId === resource.id ? '匯入中…' : '一鍵二創匯入'}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </Card>

            <Card className="grid gap-3">
              <SectionHeader title="模組化積木" />
              <div className="flex flex-wrap gap-2">
                {QUICK_BLOCK_TYPES.map((item) => (
                  <Button
                    key={item.type}
                    variant="secondary"
                    className="min-h-12"
                    onClick={() => addBlock(item.type)}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
              {blocks.length === 0 ? (
                <p className="text-body text-text-secondary">
                  尚未加入積木，請從上方快速新增講述投影、探究任務、即時測驗或反思總結。
                </p>
              ) : (
                <ol data-testid="co-prep-blocks" className="grid gap-3">
                  {blocks.map((block, index) => {
                    const contentLabel = blockContentLabel(block.type);
                    const contentValue = blockContentValue(block);
                    return (
                      <li
                        key={block.id}
                        data-testid={`co-prep-block-${block.id}`}
                        draggable
                        onDragStart={(event) => handleDragStart(index, event)}
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => handleDrop(index, event)}
                        onDragEnd={() => setDragIndex(null)}
                        className="grid gap-3 rounded-tile border border-border-subtle bg-surface-panel p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface-elevated text-body font-bold text-text-primary">
                              {index + 1}
                            </span>
                            <span className="text-title font-bold text-text-primary">
                              {BLOCK_TYPE_LABELS[block.type] ?? block.type}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              variant="secondary"
                              className="min-h-12"
                              disabled={index === 0}
                              onClick={() => moveBlock(block.id, -1)}
                            >
                              上移
                            </Button>
                            <Button
                              variant="secondary"
                              className="min-h-12"
                              disabled={index === blocks.length - 1}
                              onClick={() => moveBlock(block.id, 1)}
                            >
                              下移
                            </Button>
                            <Button
                              variant="ghost"
                              className="min-h-12"
                              onClick={() => removeBlock(block.id)}
                            >
                              刪除
                            </Button>
                          </div>
                        </div>
                        <div className="grid gap-2 md:grid-cols-2">
                          <label className="grid gap-1 text-body font-semibold text-text-primary">
                            積木標題
                            <input
                              className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas px-3 text-title"
                              value={block.title}
                              onChange={(event) =>
                                updateBlock(block.id, (current) => ({
                                  ...current,
                                  title: event.target.value,
                                }))
                              }
                            />
                          </label>
                          <label className="grid gap-1 text-body font-semibold text-text-primary">
                            課堂階段
                            <select
                              className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas px-3 text-title"
                              value={block.phase}
                              onChange={(event) =>
                                updateBlock(block.id, (current) => ({
                                  ...current,
                                  phase: event.target.value as LessonPhase,
                                }))
                              }
                            >
                              {PHASES.map((phase) => (
                                <option key={phase.value} value={phase.value}>
                                  {phase.label}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        {contentLabel ? (
                          <label className="grid gap-1 text-body font-semibold text-text-primary">
                            {contentLabel}
                            <textarea
                              className="min-h-24 w-full rounded-control border border-border-control bg-surface-canvas px-3 py-2 text-body"
                              value={contentValue}
                              onChange={(event) =>
                                updateBlockContent(block.id, event.target.value)
                              }
                            />
                          </label>
                        ) : null}
                      </li>
                    );
                  })}
                </ol>
              )}
            </Card>
          </div>

          {videoStripOpen ? (
            <aside
              data-testid="coprep-video-strip"
              className="grid min-w-0 content-start gap-3"
            >
              <Card className="grid gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-h2 font-bold text-text-primary">共備夥伴即時協作</h2>
                  <Button
                    variant="secondary"
                    className="min-h-12"
                    onClick={() => setVideoStripOpen(false)}
                  >
                    收折視訊條
                  </Button>
                </div>

                {!groupStateReady ? (
                  <p className="text-body text-text-secondary">共備群組載入中…</p>
                ) : groupsUnavailable ? (
                  <div className="grid gap-2 rounded-tile bg-surface-panel p-3">
                    <p className="text-body text-text-secondary">
                      目前尚未開啟學習交流社群，或還沒有可用的共備群組。建立群組後，就能在這裡直接和共備夥伴一起備課。
                    </p>
                    <Link
                      to="/teacher/community"
                      className="inline-flex min-h-12 items-center justify-center rounded-control border border-border-control bg-surface-canvas px-4 text-body font-semibold text-text-primary"
                    >
                      前往學習交流社群
                    </Link>
                  </div>
                ) : (
                  <>
                    <label className="grid gap-1 text-body font-semibold text-text-primary">
                      選擇共備群組
                      <select
                        aria-label="選擇共備群組"
                        className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas px-3 text-title"
                        value={activeGroupId}
                        onChange={(event) => setActiveGroupId(event.target.value)}
                      >
                        {groups.map((group) => (
                          <option key={group.id} value={group.id}>
                            {`${group.name}（${group.memberCount} 人）`}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Button
                      className="min-h-12"
                      disabled={!activeGroupId || startingClass}
                      onClick={() => void startVideoRoom()}
                    >
                      {startingClass ? '開啟中…' : '開啟共備視訊室'}
                    </Button>

                    <div className="grid gap-2">
                      <h3 className="text-title font-bold text-text-primary">最新共備訊息</h3>
                      {messagesLoading ? (
                        <p className="text-body text-text-secondary">訊息載入中…</p>
                      ) : null}
                      {!messagesLoading && messagesUnavailable ? (
                        <p className="text-body text-text-secondary">
                          共備訊息暫時無法載入，仍可先開啟共備視訊室。
                        </p>
                      ) : null}
                      {!messagesLoading && !messagesUnavailable && messages.length === 0 ? (
                        <p className="text-body text-text-secondary">
                          目前還沒有共備訊息，先傳一句話打個招呼吧。
                        </p>
                      ) : null}
                      {!messagesLoading && !messagesUnavailable && messages.length > 0 ? (
                        <ul className="grid max-h-64 gap-2 overflow-y-auto">
                          {messages.map((message) => (
                            <li
                              key={message.id}
                              className="grid gap-1 rounded-tile bg-surface-panel p-2"
                            >
                              <p className="text-meta font-semibold text-text-secondary">
                                {message.senderDisplayName}
                                {message.createdAt
                                  ? `・${formatMessageTime(message.createdAt)}`
                                  : ''}
                              </p>
                              <p className="whitespace-pre-wrap text-body text-text-primary">
                                {message.content}
                              </p>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>

                    <div className="grid gap-2">
                      <label className="grid gap-1 text-body font-semibold text-text-primary">
                        共備訊息
                        <input
                          className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas px-3 text-title"
                          value={messageText}
                          onChange={(event) => setMessageText(event.target.value)}
                          placeholder="輸入共備訊息…"
                        />
                      </label>
                      <Button
                        className="min-h-12"
                        disabled={!messageText.trim() || !activeGroupId || messageSending}
                        onClick={() => void sendMessage()}
                      >
                        {messageSending ? '傳送中…' : '傳送共備訊息'}
                      </Button>
                    </div>
                  </>
                )}
              </Card>
            </aside>
          ) : null}
        </div>
      </div>
    </RoleShell>
  );
}
