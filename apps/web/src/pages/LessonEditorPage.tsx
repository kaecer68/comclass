import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type {
  Course,
  CreateLessonInput,
  LessonBlock,
  LessonBlockType,
  QuizBlock,
  SessionStatus,
} from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../lib/api-client.js';
import { uuidv7 } from '../lib/ws-client.js';

const LICENSE_LABELS: Record<string, string> = {
  cc_by: 'CC BY（姓名標示）',
  cc_by_sa: 'CC BY-SA（相同方式分享）',
  cc_by_nc_sa: 'CC BY-NC-SA（非商業）',
  all_rights_reserved: '保留所有權利',
};

const TYPE_LABELS: Record<LessonBlockType, string> = {
  presentation: '講述投影',
  media_intro: '前導影音',
  inquiry_task: '探究任務',
  whiteboard: '共筆白板',
  field_mission: '外景任務',
  quiz: '即時測驗',
  external_embed: '外部嵌入',
  reflection: '反思總結',
};

function makePresentation(): LessonBlock {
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

function makeQuiz(): QuizBlock {
  return {
    id: uuidv7(),
    type: 'quiz',
    phase: 'in_class',
    order: 0,
    title: '即時測驗',
    curriculumCodes: [],
    payload: {
      showResultAfterSubmit: true,
      questions: [
        {
          id: uuidv7(),
          kind: 'single_choice',
          prompt: '請輸入題目',
          options: ['選項 A', '選項 B'],
          correctIndex: 0,
        },
      ],
    },
  };
}

function makeInquiry(): LessonBlock {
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
}

function makeReflection(): LessonBlock {
  return {
    id: uuidv7(),
    type: 'reflection',
    phase: 'post_class',
    order: 0,
    title: '反思總結',
    curriculumCodes: [],
    payload: {
      prompts: ['今天學到最重要的一件事是什麼？'],
      aiSocraticEnabled: true,
      includeInPortfolio: true,
    },
  };
}

function makeMediaIntro(): LessonBlock {
  return {
    id: uuidv7(),
    type: 'media_intro',
    phase: 'pre_class',
    order: 0,
    title: '前導影音',
    curriculumCodes: [],
    payload: {
      mediaUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      provider: 'youtube',
      checkpoints: [],
    },
  };
}

function makeWhiteboard(mode: 'class' | 'group' | 'individual' = 'class'): LessonBlock {
  return {
    id: uuidv7(),
    type: 'whiteboard',
    phase: 'in_class',
    order: 0,
    title:
      mode === 'group' ? '分組共筆白板' : mode === 'individual' ? '個人學習白板' : '共筆白板',
    curriculumCodes: [],
    payload: { mode },
  };
}

function makeFieldMission(): LessonBlock {
  return {
    id: uuidv7(),
    type: 'field_mission',
    phase: 'in_class',
    order: 0,
    title: '外景任務',
    curriculumCodes: [],
    payload: {
      instructions: '請完成外景採集任務',
      requireGps: false,
      allowedMedia: ['image'],
    },
  };
}

function makeExternalEmbed(): LessonBlock {
  return {
    id: uuidv7(),
    type: 'external_embed',
    phase: 'in_class',
    order: 0,
    title: '外部嵌入',
    curriculumCodes: [],
    payload: {
      url: 'https://phet.colorado.edu/',
      fallbackLink: 'https://phet.colorado.edu/',
    },
  };
}

export interface LessonEditorPageProps {
  onCreateAndLaunch?: (input: CreateLessonInput) => void | Promise<void>;
}

export function LessonEditorPage({ onCreateAndLaunch }: LessonEditorPageProps) {
  const navigate = useNavigate();
  const { id: editingLessonId } = useParams();
  const [searchParams] = useSearchParams();
  const autoLaunchRef = useRef(false);
  const [launchHint, setLaunchHint] = useState(false);
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('自然');
  const [gradeBand, setGradeBand] = useState('國中');
  const [visibility, setVisibility] = useState<'private' | 'org_plc' | 'public'>('private');
  const [contentLicense, setContentLicense] = useState<
    'cc_by' | 'cc_by_sa' | 'cc_by_nc_sa' | 'all_rights_reserved'
  >('cc_by_sa');
  const [blocks, setBlocks] = useState<LessonBlock[]>([]);
  const [launching, setLaunching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lessonId, setLessonId] = useState<string | null>(editingLessonId ?? null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [courseId, setCourseId] = useState('');
  const [startMode, setStartMode] = useState<SessionStatus>('live');
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [curriculumQuery, setCurriculumQuery] = useState('');
  const [curriculumBusy, setCurriculumBusy] = useState(false);
  const [curriculumMode, setCurriculumMode] = useState<'vector' | 'lexical' | null>(null);
  const [curriculumResults, setCurriculumResults] = useState<
    Array<{ id: string; code: string; subject: string; stage: string; domain: string | null; text: string; score: number }>
  >([]);
  const [scaffoldBusyBlockId, setScaffoldBusyBlockId] = useState<string | null>(null);
  const [forkedFromId, setForkedFromId] = useState<string | null>(null);
  const [forks, setForks] = useState<Awaited<ReturnType<typeof apiClient.listLessonForks>>>([]);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let active = true;
    void apiClient
      .listCourses(token)
      .then((rows) => {
        if (active) setCourses(rows);
      })
      .catch(() => undefined);
    if (editingLessonId) {
      void apiClient
        .listLessonForks(editingLessonId, token)
        .then((rows) => {
          if (active) setForks(rows);
        })
        .catch(() => undefined);
      void apiClient
        .getLesson(editingLessonId, token)
        .then((lesson) => {
          if (!active) return;
          setLessonId(lesson.id);
          setTitle(lesson.title);
          setSubject(lesson.subject);
          setGradeBand(lesson.gradeBand);
          setVisibility(lesson.visibility);
          setContentLicense(lesson.contentLicense);
          setForkedFromId(lesson.forkedFromId);
          setBlocks(lesson.ast.blocks as LessonBlock[]);
          // 從教案列表「開課」進入（?launch=1）：停留在編輯器並提示老師確認班級與模式，
          // 避免載入瞬間就以「未選班級 + live」直接跳走開課
          if (searchParams.get('launch') === '1' && !autoLaunchRef.current) {
            autoLaunchRef.current = true;
            setLaunchHint(true);
          }
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
    };
  }, [editingLessonId]);

  function appendBlock(block: LessonBlock) {
    setBlocks((current) => [...current, { ...block, order: current.length }]);
    setSelectedBlockId(block.id);
  }

  function removeBlock(id: string) {
    setBlocks((current) =>
      current.filter((block) => block.id !== id).map((block, index) => ({ ...block, order: index })),
    );
    setSelectedBlockId((current) => (current === id ? null : current));
  }

  function moveBlock(id: string, direction: -1 | 1) {
    setBlocks((current) => {
      const index = current.findIndex((block) => block.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.length) return current;
      const next = [...current];
      const [item] = next.splice(index, 1);
      if (!item) return current;
      next.splice(target, 0, item);
      return next.map((block, order) => ({ ...block, order }));
    });
  }

  function updateTitle(id: string, nextTitle: string) {
    setBlocks((current) =>
      current.map((block) => (block.id === id ? { ...block, title: nextTitle } : block)),
    );
  }

  function updateNotes(id: string, notes: string) {
    setBlocks((current) =>
      current.map((block) =>
        block.id === id ? { ...block, teacherOnlyNotes: notes } : block,
      ),
    );
  }

  function updateWhiteboardMode(id: string, mode: 'class' | 'group' | 'individual') {
    setBlocks((current) =>
      current.map((block) =>
        block.id === id && block.type === 'whiteboard'
          ? { ...block, payload: { ...block.payload, mode } }
          : block,
      ),
    );
  }

  function updateQuiz(
    id: string,
    updater: (block: QuizBlock) => QuizBlock,
  ) {
    setBlocks((current) =>
      current.map((block) =>
        block.id === id && block.type === 'quiz' ? updater(block) : block,
      ),
    );
  }

  async function runCurriculumSearch() {
    const q = curriculumQuery.trim();
    if (!q) {
      toast.show({ title: '請先輸入課綱關鍵詞', variant: 'error' });
      return;
    }
    setCurriculumBusy(true);
    try {
      const token = getToken();
      // 課綱領域用字（自然科學）與教案科目（自然）未必一致，檢索不帶科目過濾以免漏檢
      const res = await apiClient.searchCurriculum({ q, limit: 6 }, token);
      setCurriculumResults(res.results);
      setCurriculumMode(res.mode);
    } catch (error) {
      toast.show({ title: '課綱檢索失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setCurriculumBusy(false);
    }
  }

  function attachCodeToBlock(code: string) {
    if (!selectedBlockId) {
      toast.show({ title: '請先在下方點「選取」要掛課綱碼的教學活動', variant: 'error' });
      return;
    }
    setBlocks((current) =>
      current.map((block) =>
        block.id === selectedBlockId
          ? {
              ...block,
              curriculumCodes: [...new Set([...(block.curriculumCodes ?? []), code])],
            }
          : block,
      ),
    );
    toast.show({ title: `已掛上 ${code}`, variant: 'success' });
  }

  function removeCurriculumCode(blockId: string, code: string) {
    setBlocks((current) =>
      current.map((block) =>
        block.id === blockId
          ? { ...block, curriculumCodes: (block.curriculumCodes ?? []).filter((entry) => entry !== code) }
          : block,
      ),
    );
  }

  async function generateScaffold(block: LessonBlock) {
    if (block.type !== 'inquiry_task') return;
    const topic = block.payload.prompt?.trim() || title.trim();
    if (!topic) {
      toast.show({ title: '請先填教學活動標題或教案標題', variant: 'error' });
      return;
    }
    setScaffoldBusyBlockId(block.id);
    try {
      const token = getToken();
      const res = await apiClient.generateScaffold(
        {
          topic,
          subject: subject || undefined,
          stage: gradeBand || undefined,
          curriculumCodes: block.curriculumCodes ?? [],
        },
        token,
      );
      setBlocks((current) =>
        current.map((item) =>
          item.id === block.id && item.type === 'inquiry_task'
            ? { ...item, payload: { ...item.payload, tiers: res.tiers } }
            : item,
        ),
      );
      toast.show({
        title: res.mode === 'ai' ? 'AI 已生成三階鷹架' : '已套用三階鷹架模板',
        description: res.rationale || undefined,
        variant: 'success',
      });
    } catch (error) {
      toast.show({ title: '鷹架生成失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setScaffoldBusyBlockId(null);
    }
  }

  function buildPayload(requireBlocks: boolean): CreateLessonInput | null {
    if (!title.trim()) {
      toast.show({ title: '請輸入教案標題', variant: 'error' });
      return null;
    }
    if (requireBlocks && blocks.length === 0) {
      toast.show({ title: '至少需要一個教學活動才能開課', variant: 'error' });
      return null;
    }
    return {
      title: title.trim(),
      subject,
      gradeBand,
      visibility,
      contentLicense,
      ast: { schemaVersion: 1, blocks: blocks.map((block, order) => ({ ...block, order })) },
    };
  }

  // 只儲存不開課：編輯舊教案不再被迫開新課
  async function saveOnly() {
    if (onCreateAndLaunch) return;
    const payload = buildPayload(false);
    if (!payload) return;
    setSaving(true);
    try {
      const lesson = lessonId
        ? await apiClient.updateLesson(lessonId, payload)
        : await apiClient.createLesson(payload);
      setLessonId(lesson.id);
      toast.show({ title: '教案已儲存', variant: 'success' });
    } catch (error) {
      toast.show({ title: '儲存失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function performLaunch(payload: CreateLessonInput, existingLessonId: string | null) {
    setLaunching(true);
    try {
      if (onCreateAndLaunch) {
        await onCreateAndLaunch(payload);
      } else {
        const lesson = existingLessonId
          ? await apiClient.updateLesson(existingLessonId, payload)
          : await apiClient.createLesson(payload);
        setLessonId(lesson.id);
        const session = await apiClient.createSession({
          lessonId: lesson.id,
          courseId: courseId || undefined,
          startMode: startMode === 'scheduled' ? 'scheduled' : startMode === 'pre_class' ? 'pre_class' : 'live',
          deliveryMode: 'general',
          auditPolicy: 'enrolled_only',
        });
        sessionStorage.setItem(
          `comclass.lead.${session.sessionId}`,
          JSON.stringify({
            sessionId: session.sessionId,
            participantId: session.participantId,
            token: session.wsToken,
            joinCode: session.joinCode,
            pairingCode: session.pairingCode,
          }),
        );
        navigate(`/sessions/${session.sessionId}/lead`);
      }
    } catch (error) {
      toast.show({ title: '開課失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setLaunching(false);
    }
  }

  async function launch() {
    const payload = buildPayload(true);
    if (!payload) return;
    await performLaunch(payload, lessonId);
  }

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-4 py-6">
      <GlassPanel className="rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-accent-primary">備課工坊</p>
            <h1 className="text-3xl font-bold">{lessonId ? '編輯課堂教案' : '建立課堂教案'}</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => navigate('/teacher')}>
              返回教師工作台
            </Button>
            <Button variant="secondary" onClick={() => void saveOnly()} disabled={saving || launching}>
              {saving ? '儲存中…' : '儲存教案'}
            </Button>
            <Button onClick={() => void launch()} disabled={launching || saving}>
              {launching ? '開課中…' : '儲存並開課'}
            </Button>
          </div>
        </div>

        {launchHint ? (
          <p className="mt-4 rounded-xl bg-surface-panel px-4 py-3 text-sm font-semibold text-accent-primary">
            已載入教案。請確認班級與開課模式後，按「儲存並開課」開始課堂。
          </p>
        ) : null}

        {forkedFromId ? (
          <p className="mt-4 rounded-xl bg-surface-panel px-4 py-3 text-sm font-semibold">
            此教案改編自上游教案；授權條款受相容性約束，儲存時將驗證（BY-SA／NC-SA 不得放寬）。
          </p>
        ) : null}
        <div className="mt-5 grid gap-4 md:grid-cols-5">
          <label className="grid gap-1 text-sm font-semibold">
            教案標題
            <input
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base font-normal"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="例如：密度與浮力"
            />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            領域／科目
            <input
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base font-normal"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
            />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            學段
            <select
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base font-normal"
              value={gradeBand}
              onChange={(event) => setGradeBand(event.target.value)}
            >
              <option>國小</option>
              <option>國中</option>
              <option>高中</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            公開範圍
            <select
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base font-normal"
              value={visibility}
              onChange={(event) =>
                setVisibility(event.target.value as 'private' | 'org_plc' | 'public')
              }
            >
              <option value="private">僅自己</option>
              <option value="org_plc">機構內共享</option>
              <option value="public">公開（社群可衍生）</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            授權條款
            <select
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base font-normal"
              value={contentLicense}
              onChange={(event) =>
                setContentLicense(
                  event.target.value as
                    | 'cc_by'
                    | 'cc_by_sa'
                    | 'cc_by_nc_sa'
                    | 'all_rights_reserved',
                )
              }
            >
              <option value="cc_by_sa">CC BY-SA（相同方式分享）</option>
              <option value="cc_by">CC BY（姓名標示）</option>
              <option value="cc_by_nc_sa">CC BY-NC-SA（非商業）</option>
              <option value="all_rights_reserved">保留所有權利</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            開課班級
            <select
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base font-normal"
              value={courseId}
              onChange={(event) => setCourseId(event.target.value)}
            >
              <option value="">不綁定班級（臨時開課）</option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>{course.name}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            啟動模式
            <select
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base font-normal"
              value={startMode}
              onChange={(event) => setStartMode(event.target.value as SessionStatus)}
            >
              <option value="live">直接上課</option>
              <option value="pre_class">課前預習</option>
              <option value="scheduled">排定課堂</option>
            </select>
          </label>
        </div>
      </GlassPanel>

      <GlassPanel className="mt-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">108 課綱對齊</h2>
            <p className="mt-1 text-sm text-text-secondary">
              搜尋課綱條目，掛到下方選取的教學活動；可切換「語意檢索」與「詞彙檢索」。
            </p>
          </div>
          {curriculumMode ? (
            <span className="rounded-full bg-surface-panel px-3 py-1 text-sm font-semibold">
              {curriculumMode === 'vector' ? '語意檢索' : '詞彙檢索'}
            </span>
          ) : null}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            aria-label="課綱關鍵詞"
            className="min-h-12 flex-1 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base"
            value={curriculumQuery}
            onChange={(event) => setCurriculumQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void runCurriculumSearch();
            }}
            placeholder="例如：水循環、一元一次方程式"
          />
          <Button variant="secondary" onClick={() => void runCurriculumSearch()} disabled={curriculumBusy}>
            {curriculumBusy ? '檢索中…' : '搜尋課綱'}
          </Button>
        </div>
        {curriculumResults.length > 0 ? (
          <ul className="mt-3 grid gap-2">
            {curriculumResults.map((item) => (
              <li key={item.id} className="rounded-xl bg-surface-panel p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {item.code} · {item.subject}（{item.stage}）
                    </p>
                    <p className="mt-1 text-sm text-text-secondary">{item.text}</p>
                  </div>
                  <Button variant="ghost" onClick={() => attachCodeToBlock(item.code)}>
                    掛到選取的教學活動
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : curriculumMode ? (
          <p className="mt-3 text-sm text-text-secondary">查無符合條目，請換關鍵詞再試。</p>
        ) : (
          <p className="mt-3 text-sm text-text-secondary">輸入關鍵詞後按「搜尋課綱」。</p>
        )}
      </GlassPanel>

      {forks.length > 0 ? (
        <GlassPanel className="mt-4 rounded-2xl p-5">
          <h2 className="text-xl font-bold">教案改編紀錄</h2>
          <p className="mt-1 text-sm text-text-secondary">這份教案被下列教案改編（改編紀錄已驗證）。</p>
          <ul className="mt-3 grid gap-2">
            {forks.map((fork) => (
              <li key={fork.id} className="rounded-xl bg-surface-panel p-3 text-sm">
                <span className="font-semibold">{fork.title}</span>
                <span className="ml-2 text-text-secondary">
                  {LICENSE_LABELS[fork.contentLicense] ?? fork.contentLicense}
                </span>
              </li>
            ))}
          </ul>
        </GlassPanel>
      ) : null}

      <section className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl font-bold">
            教學活動 <span className="text-base font-normal text-text-secondary">共 {blocks.length} 個教學活動</span>
          </h2>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => appendBlock(makePresentation())}>
              新增講述投影
            </Button>
            <Button variant="secondary" onClick={() => appendBlock(makeQuiz())}>
              新增即時測驗
            </Button>
            <Button variant="secondary" onClick={() => appendBlock(makeInquiry())}>
              新增探究任務
            </Button>
            <Button variant="secondary" onClick={() => appendBlock(makeReflection())}>
              新增反思總結
            </Button>
            <Button variant="secondary" onClick={() => appendBlock(makeMediaIntro())}>
              新增前導影音
            </Button>
            <Button variant="secondary" onClick={() => appendBlock(makeWhiteboard('class'))}>
              新增共筆白板
            </Button>
            <Button variant="secondary" onClick={() => appendBlock(makeWhiteboard('group'))}>
              新增分組白板
            </Button>
            <Button variant="secondary" onClick={() => appendBlock(makeWhiteboard('individual'))}>
              新增個人白板
            </Button>
            <Button variant="secondary" onClick={() => appendBlock(makeFieldMission())}>
              新增外景任務
            </Button>
            <Button variant="secondary" onClick={() => appendBlock(makeExternalEmbed())}>
              新增外部嵌入
            </Button>
          </div>
        </div>

        <div className="mt-4 grid gap-3">
          {blocks.map((block, index) => (
            <GlassPanel
              key={block.id}
              className={`rounded-2xl p-4 ${
                selectedBlockId === block.id ? 'ring-2 ring-accent-primary' : ''
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-accent-primary px-3 py-1 text-sm font-bold text-on-accent">
                    {index + 1}
                  </span>
                  <span className="font-semibold">{TYPE_LABELS[block.type]}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant={selectedBlockId === block.id ? 'primary' : 'ghost'}
                    aria-label={`選取 ${block.title}`}
                    onClick={() => setSelectedBlockId(block.id)}
                  >
                    {selectedBlockId === block.id ? '已選取' : '選取'}
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label={`上移 ${block.title}`}
                    onClick={() => moveBlock(block.id, -1)}
                  >
                    上移
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label={`下移 ${block.title}`}
                    onClick={() => moveBlock(block.id, 1)}
                  >
                    下移
                  </Button>
                  <Button
                    variant="danger"
                    aria-label={`刪除 ${block.title}`}
                    onClick={() => removeBlock(block.id)}
                  >
                    刪除
                  </Button>
                </div>
              </div>

              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <label className="grid gap-1 text-sm font-semibold">
                  教學活動標題
                  <input
                    className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base font-normal"
                    value={block.title}
                    onChange={(event) => updateTitle(block.id, event.target.value)}
                  />
                </label>
                <label className="grid gap-1 text-sm font-semibold">
                  教師備註（不傳送給投影畫面／學生）
                  <input
                    className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base font-normal"
                    value={block.teacherOnlyNotes ?? ''}
                    onChange={(event) => updateNotes(block.id, event.target.value)}
                  />
                </label>
              </div>

              {block.curriculumCodes && block.curriculumCodes.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {block.curriculumCodes.map((code) => (
                    <button
                      key={code}
                      aria-label={`移除課綱碼 ${code}`}
                      className="min-h-12 rounded-full bg-surface-panel px-3 py-1 text-sm font-semibold"
                      onClick={() => removeCurriculumCode(block.id, code)}
                    >
                      {code} ×
                    </button>
                  ))}
                </div>
              ) : null}

              {block.type === 'whiteboard' ? (
                <label className="mt-3 grid max-w-xs gap-1 text-sm font-semibold">
                  白板模式
                  <select
                    className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base font-normal"
                    value={block.payload.mode}
                    onChange={(event) =>
                      updateWhiteboardMode(
                        block.id,
                        event.target.value as 'class' | 'group' | 'individual',
                      )
                    }
                  >
                    <option value="class">全班共用</option>
                    <option value="group">分組共用</option>
                    <option value="individual">個人</option>
                  </select>
                </label>
              ) : null}

              {block.type === 'quiz' ? (
                <div className="mt-3 grid gap-3">
                  {block.payload.questions.map((question, questionIndex) => (
                    <div key={question.id} className="rounded-xl bg-surface-panel p-3">
                      <label className="grid gap-1 text-sm font-semibold">
                        題目 {questionIndex + 1}
                        <input
                          className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base font-normal"
                          value={question.prompt}
                          onChange={(event) =>
                            updateQuiz(block.id, (quiz) => ({
                              ...quiz,
                              payload: {
                                ...quiz.payload,
                                questions: quiz.payload.questions.map((item) =>
                                  item.id === question.id
                                    ? { ...item, prompt: event.target.value }
                                    : item,
                                ),
                              },
                            }))
                          }
                        />
                      </label>
                      {question.kind === 'single_choice' ? (
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          {question.options.map((option, optionIndex) => (
                            <input
                              key={`${question.id}-${optionIndex}`}
                              aria-label={`題目 ${questionIndex + 1} 選項 ${optionIndex + 1}`}
                              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                              value={option}
                              onChange={(event) =>
                                updateQuiz(block.id, (quiz) => ({
                                  ...quiz,
                                  payload: {
                                    ...quiz.payload,
                                    questions: quiz.payload.questions.map((item) => {
                                      if (item.id !== question.id || item.kind !== 'single_choice') {
                                        return item;
                                      }
                                      const options = [...item.options];
                                      options[optionIndex] = event.target.value;
                                      return { ...item, options };
                                    }),
                                  },
                                }))
                              }
                            />
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ))}
                  <Button
                    variant="secondary"
                    onClick={() =>
                      updateQuiz(block.id, (quiz) => ({
                        ...quiz,
                        payload: {
                          ...quiz.payload,
                          questions: [
                            ...quiz.payload.questions,
                            {
                              id: uuidv7(),
                              kind: 'single_choice',
                              prompt: '請輸入題目',
                              options: ['選項 A', '選項 B'],
                              correctIndex: 0,
                            },
                          ],
                        },
                      }))
                    }
                  >
                    新增題目
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      updateQuiz(block.id, (quiz) => ({
                        ...quiz,
                        payload: {
                          ...quiz.payload,
                          questions: [
                            ...quiz.payload.questions,
                            {
                              id: uuidv7(),
                              kind: 'multi_choice',
                              prompt: '請輸入多選題目',
                              options: ['選項 A', '選項 B', '選項 C'],
                              correctIndexes: [0, 1],
                            },
                          ],
                        },
                      }))
                    }
                  >
                    新增多選題
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      updateQuiz(block.id, (quiz) => ({
                        ...quiz,
                        payload: {
                          ...quiz.payload,
                          questions: [
                            ...quiz.payload.questions,
                            {
                              id: uuidv7(),
                              kind: 'short_text',
                              prompt: '請輸入簡答題目',
                              acceptedAnswers: [],
                            },
                          ],
                        },
                      }))
                    }
                  >
                    新增簡答題
                  </Button>
                </div>
              ) : null}

              {block.type === 'inquiry_task' ? (
                <div className="mt-3 grid gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold">三階差異化鷹架</p>
                    <Button
                      variant="secondary"
                      onClick={() => void generateScaffold(block)}
                      disabled={scaffoldBusyBlockId === block.id}
                    >
                      {scaffoldBusyBlockId === block.id ? '生成中…' : 'AI 生成三階鷹架'}
                    </Button>
                  </div>
                  <label className="grid gap-1 text-sm font-semibold">
                    題目
                    <input
                      className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base font-normal"
                      value={block.payload.prompt}
                      onChange={(event) =>
                        setBlocks((current) =>
                          current.map((item) =>
                            item.id === block.id && item.type === 'inquiry_task'
                              ? { ...item, payload: { ...item.payload, prompt: event.target.value } }
                              : item,
                          ),
                        )
                      }
                    />
                  </label>
                  {(['scaffold', 'standard', 'challenge'] as const).map((tier) => (
                    <label key={tier} className="grid gap-1 text-sm font-semibold">
                      {tier === 'scaffold' ? '基礎（提示）' : tier === 'standard' ? '標準（任務）' : '進階（挑戰）'}
                      <textarea
                        rows={3}
                        className="rounded-xl border border-border-subtle bg-surface-canvas px-3 py-2 text-base font-normal"
                        value={block.payload.tiers[tier]}
                        onChange={(event) =>
                          setBlocks((current) =>
                            current.map((item) =>
                              item.id === block.id && item.type === 'inquiry_task'
                                ? {
                                    ...item,
                                    payload: {
                                      ...item.payload,
                                      tiers: { ...item.payload.tiers, [tier]: event.target.value },
                                    },
                                  }
                                : item,
                            ),
                          )
                        }
                      />
                    </label>
                  ))}
                </div>
              ) : null}

              {block.type === 'presentation' ? (
                <div className="mt-3 grid gap-3">
                  {block.payload.slides.map((slide, slideIndex) => (
                    <div key={slide.id ?? slideIndex} className="grid gap-2 rounded-xl bg-surface-panel p-3 md:grid-cols-2">
                      <input
                        aria-label={`投影片 ${slideIndex + 1} 標題`}
                        className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                        value={slide.title}
                        onChange={(event) =>
                          setBlocks((current) =>
                            current.map((item) =>
                              item.id === block.id && item.type === 'presentation'
                                ? {
                                    ...item,
                                    payload: {
                                      ...item.payload,
                                      slides: item.payload.slides.map((entry, entryIndex) =>
                                        entryIndex === slideIndex
                                          ? { ...entry, title: event.target.value }
                                          : entry,
                                      ),
                                    },
                                  }
                                : item,
                            ),
                          )
                        }
                      />
                      <input
                        aria-label={`投影片 ${slideIndex + 1} 內容`}
                        className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                        value={slide.markdown}
                        onChange={(event) =>
                          setBlocks((current) =>
                            current.map((item) =>
                              item.id === block.id && item.type === 'presentation'
                                ? {
                                    ...item,
                                    payload: {
                                      ...item.payload,
                                      slides: item.payload.slides.map((entry, entryIndex) =>
                                        entryIndex === slideIndex
                                          ? { ...entry, markdown: event.target.value }
                                          : entry,
                                      ),
                                    },
                                  }
                                : item,
                            ),
                          )
                        }
                      />
                    </div>
                  ))}
                </div>
              ) : null}
            </GlassPanel>
          ))}
        </div>
      </section>
    </main>
  );
}
