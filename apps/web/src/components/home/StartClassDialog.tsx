import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, MonitorPlay, Moon, Presentation, Users } from 'lucide-react';
import type {
  Course,
  Lesson,
  SessionAuditPolicy,
  SessionDeliveryMode,
} from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { useModuleFlags } from '../ui/ModuleGate.js';
import { Modal } from '../ui/Modal.js';
import { Row } from '../ui/Card.js';
import { AppIcon } from '../AppIcon.js';
import { AppButton } from '../ui/AppButton.js';

type StartMode = 'live' | 'pre_class' | 'scheduled';

/**
 * 【立即開課】彈窗（R2 視覺規格 §2）。
 *
 * 權限裁切（SSOT §4）：
 * - 教師：選一般／線上教室後進入開課設定（教案、班級、開課方式、旁聽政策），直接建立並進入教室；
 *   也可前往「制定教課計畫・選教案」。
 * - 學生：嚴格屏蔽「制定教課計畫／選教案」，僅見翻轉小老師兩種形式與降級說明。
 */
export function StartClassDialog({
  open,
  onClose,
  role,
}: {
  open: boolean;
  onClose: () => void;
  role: 'teacher' | 'student';
}) {
  const navigate = useNavigate();
  const flags = useModuleFlags();
  const [step, setStep] = useState<'choose' | 'configure'>('choose');
  const [deliveryMode, setDeliveryMode] = useState<SessionDeliveryMode>('general');
  const [quickPresentation, setQuickPresentation] = useState(false);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [lessonId, setLessonId] = useState('');
  const [courseId, setCourseId] = useState('');
  const [startMode, setStartMode] = useState<StartMode>('live');
  const [auditPolicy, setAuditPolicy] = useState<SessionAuditPolicy>('enrolled_only');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) {
      setStep('choose');
      setQuickPresentation(false);
      setError('');
      setBusy(false);
      return;
    }
    if (role !== 'teacher') return;
    const token = getToken();
    if (!token) return;
    let cancelled = false;
    setLoadingOptions(true);
    void Promise.all([apiClient.listLessons(token), apiClient.listCourses(token)])
      .then(([lessonRows, courseRows]) => {
        if (cancelled) return;
        setLessons(Array.isArray(lessonRows) ? lessonRows : []);
        setCourses(Array.isArray(courseRows) ? courseRows : []);
      })
      .catch((cause) => {
        if (!cancelled) setError(getErrorMessage(cause));
      })
      .finally(() => {
        if (!cancelled) setLoadingOptions(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, role]);

  useEffect(() => {
    if (step === 'configure' && quickPresentation && !lessonId && lessons.length > 0) {
      setLessonId(lessons[0]!.id);
    }
  }, [step, quickPresentation, lessonId, lessons]);

  function go(path: string) {
    onClose();
    navigate(path);
  }

  function chooseMode(mode: SessionDeliveryMode) {
    setDeliveryMode(mode);
    setQuickPresentation(false);
    if (mode === 'general') setAuditPolicy('enrolled_only');
    setError('');
    setStep('configure');
  }

  function chooseQuickPresentation() {
    setDeliveryMode('general');
    setQuickPresentation(true);
    setAuditPolicy('enrolled_only');
    setLessonId(lessons[0]?.id ?? '');
    setError('');
    setStep('configure');
  }

  async function submitQuickBlank() {
    const token = getToken();
    if (!token || busy) return;
    setBusy(true);
    setError('');
    try {
      const lesson = await apiClient.createLesson({
        title: '快速無線投影簡報',
        subject: '綜合',
        gradeBand: '通用',
        visibility: 'private',
        contentLicense: 'cc_by_sa',
        ast: {
          schemaVersion: 1,
          blocks: [
            {
              id: crypto.randomUUID(),
              type: 'presentation',
              phase: 'in_class',
              order: 0,
              title: '即時投影畫面',
              curriculumCodes: [],
              payload: {
                slides: [
                  {
                    title: '快速無線投影',
                    markdown:
                      '# 快速無線投影\n\n點擊上方「開啟共用白板」即可即時書寫講解，或點「展開完整翻轉控台」啟用測驗、舉手與班班相聯。',
                  },
                ],
              },
            },
          ],
        },
      });
      const created = await apiClient.createSession({
        lessonId: lesson.id,
        startMode: 'live',
        deliveryMode: 'general',
        auditPolicy: 'enrolled_only',
      });
      sessionStorage.setItem(
        `comclass.lead.${created.sessionId}`,
        JSON.stringify({
          sessionId: created.sessionId,
          participantId: created.participantId,
          token: created.wsToken,
          joinCode: created.joinCode,
          pairingCode: created.pairingCode,
          deliveryMode: created.deliveryMode ?? 'general',
          auditPolicy: created.auditPolicy ?? 'enrolled_only',
          ...(created.auditCode ? { auditCode: created.auditCode } : {}),
          quickPresentation: true,
        }),
      );
      onClose();
      navigate(`/sessions/${created.sessionId}/lead`);
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function submitCreate() {
    const token = getToken();
    if (!token || !lessonId || busy) return;
    setBusy(true);
    setError('');
    try {
      const created = await apiClient.createSession({
        lessonId,
        ...(courseId ? { courseId } : {}),
        startMode,
        deliveryMode,
        auditPolicy: deliveryMode === 'online' ? auditPolicy : 'enrolled_only',
      });
      sessionStorage.setItem(
        `comclass.lead.${created.sessionId}`,
        JSON.stringify({
          sessionId: created.sessionId,
          participantId: created.participantId,
          token: created.wsToken,
          joinCode: created.joinCode,
          pairingCode: created.pairingCode,
          deliveryMode: created.deliveryMode ?? deliveryMode,
          auditPolicy: created.auditPolicy ?? auditPolicy,
          ...(created.auditCode ? { auditCode: created.auditCode } : {}),
          quickPresentation: quickPresentation && deliveryMode === 'general',
        }),
      );
      onClose();
      navigate(`/sessions/${created.sessionId}/lead`);
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const title =
    role === 'teacher' && step === 'configure'
      ? quickPresentation
        ? '快速無線投影開課設定'
        : deliveryMode === 'online'
          ? '線上教室開課設定'
          : '一般教室開課設定'
      : '立即開課';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={
        role === 'teacher'
          ? step === 'choose'
            ? '選擇這一堂課要用哪一種教室。'
            : '選好教案與開課方式後，立即進入教室。'
          : '翻轉小老師可以選擇這兩種形式。'
      }
    >
      {role === 'teacher' ? (
        step === 'choose' ? (
          <ul className="grid gap-2">
            <li>
              <Row
                title="一般教室（軟體廣播＋LMS）"
                meta="教室現場授課、廣播投影與線上測驗"
                onClick={() => chooseMode('general')}
                trailing={<AppIcon icon={MonitorPlay} className="h-6 w-6 text-text-secondary" />}
              />
            </li>
            <li>
              <Row
                title="快速無線投影（極簡簡報）"
                meta="免複雜控台，立即投影教材與白板，課中可一鍵展開完整翻轉功能"
                onClick={chooseQuickPresentation}
                trailing={<AppIcon icon={Presentation} className="h-6 w-6 text-text-secondary" />}
              />
            </li>
            {flags.remoteVideo ? (
              <li>
                <Row
                  title="線上教室（多方視訊會議）"
                  meta="線上同步授課、深色視訊舞台與公開旁聽"
                  onClick={() => chooseMode('online')}
                  trailing={<AppIcon icon={Users} className="h-6 w-6 text-text-secondary" />}
                />
              </li>
            ) : null}
            <li>
              <Row
                title="課後遠距共備室"
                meta="居家夜間護眼共備，模組化二創教案並一鍵開啟共備視訊"
                onClick={() => go('/teacher/co-prep')}
                trailing={<AppIcon icon={Moon} className="h-6 w-6 text-text-secondary" />}
              />
            </li>
            <li>
              <Row
                title="制定教課計畫・選教案"
                meta="先準備教案再開課"
                onClick={() => go('/teacher/lessons')}
                trailing={<AppIcon icon={Presentation} className="h-6 w-6 text-text-secondary" />}
              />
            </li>
          </ul>
        ) : (
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submitCreate();
            }}
          >
            <div className="flex items-center gap-2">
              <AppButton
                variant="ghost"
                iconOnly
                aria-label="返回選擇教室類型"
                icon={<AppIcon icon={ArrowLeft} />}
                onClick={() => setStep('choose')}
              />
              <span className="text-body font-semibold text-text-secondary">
                {quickPresentation
                  ? '快速無線投影・極簡簡報'
                  : deliveryMode === 'online'
                    ? '多方視訊會議・深色教室'
                    : '軟體廣播＋LMS・淺色教室'}
              </span>
            </div>

            <label className="grid gap-1 text-body font-semibold text-text-primary">
              選擇教案
              <select
                aria-label="選擇教案"
                required
                className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-canvas px-3 text-title"
                value={lessonId}
                onChange={(event) => setLessonId(event.target.value)}
              >
                <option value="">
                  {loadingOptions ? '教案載入中…' : '請選擇教案'}
                </option>
                {lessons.map((lesson) => (
                  <option key={lesson.id} value={lesson.id}>
                    {lesson.title}
                  </option>
                ))}
              </select>
            </label>

            {lessons.length === 0 && !loadingOptions ? (
              <div className="rounded-tile bg-surface-panel p-3 text-body text-text-secondary">
                {quickPresentation ? (
                  <>
                    目前還沒有教案，可以直接建立一份空白快速簡報並進教室投影。
                    <div className="mt-2">
                      <AppButton
                        variant="primary"
                        loading={busy}
                        onClick={() => void submitQuickBlank()}
                      >
                        建立空白快速簡報並直接進教室
                      </AppButton>
                    </div>
                  </>
                ) : (
                  <>
                    目前還沒有教案，請先建立教案再開課。
                    <div className="mt-2">
                      <AppButton variant="outline" onClick={() => go('/teacher/lessons/new')}>
                        前往建立教案
                      </AppButton>
                    </div>
                  </>
                )}
              </div>
            ) : null}

            <label className="grid gap-1 text-body font-semibold text-text-primary">
              選擇班級（選填）
              <select
                aria-label="選擇班級"
                className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-canvas px-3 text-title"
                value={courseId}
                onChange={(event) => setCourseId(event.target.value)}
              >
                <option value="">不綁定班級</option>
                {courses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.name}
                  </option>
                ))}
              </select>
            </label>

            <fieldset className="grid gap-2">
              <legend className="text-body font-semibold text-text-primary">開課方式</legend>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ['live', '立即上課'],
                    ['pre_class', '課前預習'],
                    ['scheduled', '排定課堂'],
                  ] as const
                ).map(([value, label]) => (
                  <label
                    key={value}
                    className="inline-flex min-h-12 items-center gap-2 rounded-control border border-border-control px-3 text-body"
                  >
                    <input
                      type="radio"
                      name="startMode"
                      value={value}
                      checked={startMode === value}
                      onChange={() => setStartMode(value)}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>

            {deliveryMode === 'online' ? (
              <fieldset className="grid gap-2">
                <legend className="text-body font-semibold text-text-primary">旁聽設定</legend>
                <div className="grid gap-2">
                  {(
                    [
                      ['enrolled_only', '僅已修課學生', '不開放旁聽'],
                      ['public', '公開旁聽', '任何人從公開課卡直接進入'],
                      ['code_required', '需旁聽碼', '系統產生 6 位數旁聽碼，驗證後才能旁聽'],
                    ] as const
                  ).map(([value, label, hint]) => (
                    <label
                      key={value}
                      className="flex min-h-12 items-center gap-3 rounded-control border border-border-control px-3 py-2"
                    >
                      <input
                        type="radio"
                        name="auditPolicy"
                        value={value}
                        checked={auditPolicy === value}
                        onChange={() => setAuditPolicy(value)}
                      />
                      <span className="min-w-0">
                        <span className="block text-body font-semibold text-text-primary">{label}</span>
                        <span className="block text-meta text-text-secondary">{hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}

            {error ? (
              <p role="alert" className="text-body text-accent-warn">
                {error}
              </p>
            ) : null}

            <AppButton
              type="submit"
              variant="primary"
              role="teacher"
              size="lg"
              loading={busy}
              disabled={!lessonId}
              className="w-full"
            >
              {quickPresentation ? '開始快速無線投影' : '建立並進入教室'}
            </AppButton>
          </form>
        )
      ) : (
        <div className="grid gap-3">
          <ul className="grid gap-2">
            <li>
              <Row
                title="小組教室投影展示"
                meta="把自己的作品投影給同學看"
                trailing={<AppIcon icon={MonitorPlay} className="h-6 w-6 text-text-secondary" />}
              />
            </li>
            <li>
              <Row
                title="發起同學線上討論室"
                meta="和同學開一個線上小教室討論"
                trailing={<AppIcon icon={Users} className="h-6 w-6 text-text-secondary" />}
              />
            </li>
          </ul>
          <div className="rounded-card border border-border-subtle border-l-4 border-l-accent-lock bg-accent-lock-soft p-4">
            <p className="text-title font-bold text-text-primary">
              你的帳號目前無法開課，翻轉小老師功能即將推出
            </p>
            <p className="mt-1 text-body text-text-secondary">
              開課功能目前只開放給教師，學生端的兩種形式會先保留入口。
            </p>
            <div className="mt-3">
              <AppButton variant="outline" onClick={() => go('/student/review')}>
                回到我的學習
              </AppButton>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
