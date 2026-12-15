import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Eye, Presentation } from 'lucide-react';
import { GlassPanel } from '@comclass/ui';
import type { ProjectedRoomState } from '@comclass/contracts';
import {
  useWhiteboardDocuments,
  useWhiteboardOverlaySignal,
} from '../lib/use-whiteboards.js';
import { SessionWsClient } from '../lib/ws-client.js';
import { SessionShell, type SessionConnectionStatus } from '../components/session/SessionShell.js';
import {
  ClassLinkButton,
  ClassLinkDialog,
} from '../components/classroom/ClassLinkDialog.js';
import {
  WhiteboardOverlay,
  resolveClassWhiteboardDocument,
} from '../components/classroom/WhiteboardOverlay.js';
import { AppButton } from '../components/ui/AppButton.js';
import { AppIcon } from '../components/AppIcon.js';

const WhiteboardPanel = lazy(() =>
  import('../components/WhiteboardPanel.js').then((module) => ({
    default: module.WhiteboardPanel,
  })),
);

interface StoredAudit {
  sessionId: string;
  token: string;
  anonAlias: string;
}

export function readStoredAudit(sessionId: string): StoredAudit | null {
  try {
    const raw = sessionStorage.getItem(`comclass.audit.${sessionId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredAudit> & { wsToken?: string };
    const token = parsed.token ?? parsed.wsToken;
    if (!token) return null;
    return {
      sessionId,
      token,
      anonAlias: parsed.anonAlias ?? '旁聽學員',
    };
  } catch {
    return null;
  }
}

export function AuditSessionView({
  state,
  anonAlias,
  whiteboardToken,
  whiteboards,
  connectionStatus = 'connected',
  onLeave,
}: {
  state: ProjectedRoomState;
  anonAlias: string;
  whiteboardToken?: string;
  whiteboards?: Parameters<typeof resolveClassWhiteboardDocument>[0];
  connectionStatus?: SessionConnectionStatus;
  onLeave?: () => void;
}) {
  const [classLinkOpen, setClassLinkOpen] = useState(false);
  const [whiteboardOpen, setWhiteboardOpen] = useState(false);
  const block = state.activeBlock;
  const sharedDoc = resolveClassWhiteboardDocument(whiteboards ?? null, state.activeBlockId);
  const teacherOverlayOpen = useWhiteboardOverlaySignal(sharedDoc?.documentName, whiteboardToken);
  const activeWhiteboardDoc =
    block?.type === 'whiteboard' && block.payload.mode === 'class'
      ? (whiteboards?.documents.find(
          (doc) => doc.blockId === block.id && doc.scope === 'class',
        ) ?? sharedDoc)
      : sharedDoc;
  const showWhiteboard = Boolean(
    whiteboardToken && activeWhiteboardDoc && (teacherOverlayOpen || block?.type === 'whiteboard'),
  );

  return (
    <>
      <SessionShell
        theme="general"
        courseName={block?.title ?? (state.joinCode ? `公開課 ${state.joinCode}` : '公開課旁聽')}
        roleLabel={`旁聽・${anonAlias}`}
        connectionStatus={connectionStatus}
        onBackToWorkspace={onLeave}
        backLabel="返回首頁"
        headerActions={<ClassLinkButton onClick={() => setClassLinkOpen(true)} />}
        onLeaveSession={onLeave}
        leaveLabel="離開旁聽"
        leaveHint="離開旁聽不會影響課堂進行，之後仍可從公開課卡片再次進入。"
      >
        <div className="grid gap-3 pb-8">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border-subtle bg-surface-elevated px-4 py-3">
            <p className="flex items-center gap-2 text-body text-text-secondary">
              <AppIcon icon={Eye} className="h-5 w-5 text-role-student" />
              你正在旁聽線上即時教學，畫面與教學活動會跟隨教師同步。
            </p>
            <AppButton
              variant="outline"
              icon={<AppIcon icon={Presentation} className="h-5 w-5" />}
              onClick={() => setWhiteboardOpen(true)}
            >
              看白板
            </AppButton>
          </div>

          <GlassPanel className="min-h-[56dvh] rounded-card p-4 md:p-6">
            {showWhiteboard && activeWhiteboardDoc && whiteboardToken ? (
              <div className="h-[62dvh] min-h-[420px]">
                <Suspense
                  fallback={<p className="p-4 text-text-secondary">白板載入中…</p>}
                >
                  <WhiteboardPanel
                    documentName={activeWhiteboardDoc.documentName}
                    token={whiteboardToken}
                    readOnly
                    compact={false}
                    userName={anonAlias}
                  />
                </Suspense>
              </div>
            ) : block?.type === 'presentation' ? (
              <div className="mx-auto grid max-w-4xl gap-4">
                {block.payload.slides.map((slide, index) => (
                  <article key={slide.id ?? index} className="rounded-tile bg-surface-panel p-5">
                    <h2 className="text-h1 font-bold text-text-primary">{slide.title}</h2>
                    <p className="mt-3 whitespace-pre-wrap text-title leading-relaxed text-text-secondary">
                      {slide.markdown}
                    </p>
                  </article>
                ))}
              </div>
            ) : block?.type === 'quiz' ? (
              <div className="mx-auto grid max-w-3xl gap-4">
                {block.payload.questions.map((question) => (
                  <div key={question.id} className="rounded-tile bg-surface-panel p-4">
                    <p className="text-title font-bold text-text-primary">{question.prompt}</p>
                    {question.kind === 'single_choice' || question.kind === 'multi_choice' ? (
                      <ul className="mt-2 grid gap-1 text-body text-text-secondary">
                        {question.options.map((option, index) => (
                          <li key={`${question.id}-${index}`}>・{option}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : block?.type === 'inquiry_task' ? (
              <p className="mx-auto max-w-3xl whitespace-pre-wrap text-title text-text-primary">
                {block.payload.prompt}
              </p>
            ) : (
              <div className="grid min-h-[40dvh] place-items-center text-center">
                <p className="text-title text-text-secondary">
                  {block?.title ?? '等待教師切換教學活動'}
                </p>
              </div>
            )}
          </GlassPanel>
        </div>
      </SessionShell>

      <ClassLinkDialog
        open={classLinkOpen}
        onClose={() => setClassLinkOpen(false)}
        state={state}
      />
      <WhiteboardOverlay
        open={whiteboardOpen}
        onClose={() => setWhiteboardOpen(false)}
        whiteboards={whiteboards ?? null}
        activeBlockId={state.activeBlockId}
        token={whiteboardToken}
        userName={anonAlias}
        readOnly
      />
    </>
  );
}

export function AuditSessionPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [stored] = useState(() => (id ? readStoredAudit(id) : null));
  const [state, setState] = useState<ProjectedRoomState | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const whiteboards = useWhiteboardDocuments(
    id,
    stored?.token,
    state ? state.activeBlockId : null,
  );

  useEffect(() => {
    if (!stored || !id) return;
    const client = new SessionWsClient({
      sessionId: id,
      token: stored.token,
      onState: setState,
      onConnectionChange: setWsConnected,
    });
    client.connect();
    return () => client.close();
  }, [id, stored]);

  if (!stored) {
    return (
      <main className="grid min-h-screen place-items-center bg-surface-canvas p-6">
        <GlassPanel className="grid w-full max-w-md gap-3 rounded-hero p-6 text-center">
          <h1 className="text-h1 font-bold text-text-primary">尚未取得旁聽資格</h1>
          <p className="text-body text-text-secondary">
            請先從首頁的公開即時課程選擇課程；若該課需要旁聽碼，輸入 6 位數旁聽碼後即可進入。
          </p>
          <Link
            to="/"
            className="inline-flex min-h-12 items-center justify-center rounded-control bg-accent-primary px-5 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
          >
            返回公開課選擇
          </Link>
        </GlassPanel>
      </main>
    );
  }

  if (!state) {
    return (
      <main className="grid min-h-screen place-items-center bg-surface-canvas p-6">
        <GlassPanel className="rounded-card p-6" role="status" aria-live="polite">
          正在進入旁聽教室…
        </GlassPanel>
      </main>
    );
  }

  return (
    <AuditSessionView
      state={state}
      anonAlias={stored.anonAlias}
      whiteboardToken={stored.token}
      whiteboards={whiteboards.data}
      connectionStatus={wsConnected ? 'connected' : 'connecting'}
      onLeave={() => {
        sessionStorage.removeItem(`comclass.audit.${id}`);
        navigate('/');
      }}
    />
  );
}
