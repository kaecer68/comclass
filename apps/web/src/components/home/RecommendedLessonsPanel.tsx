import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Radio, Sparkles } from 'lucide-react';
import type {
  RecommendedLesson,
  SessionListItem,
} from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { LICENSE_LABELS } from '../../lib/license-labels.js';
import { Card } from '../ui/Card.js';
import { Chip, StatusPill } from '../ui/Chip.js';
import { EmptyState, ErrorState, Skeleton } from '../ui/StateViews.js';
import { CodeInput } from '../ui/CodeInput.js';
import { Modal } from '../ui/Modal.js';
import { AppButton } from '../ui/AppButton.js';
import { AppIcon } from '../AppIcon.js';

/**
 * 學生「AI 自適應推薦公開課」分頁（R2 視覺規格 §8）。
 * - 已修課堂：一鍵 /enter 直入（零 6 碼攔截）。
 * - 進行中公開課：auditRequired=false 直接 /audit；auditRequired=true 才彈 6 位數旁聽碼框。
 * - 無進行中課堂：誠實顯示「尚未開課」。
 */
export function RecommendedLessonsPanel() {
  const navigate = useNavigate();
  const [items, setItems] = useState<RecommendedLesson[]>([]);
  const [mySessions, setMySessions] = useState<SessionListItem[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [codeTarget, setCodeTarget] = useState<RecommendedLesson | null>(null);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');

  const load = useCallback(() => {
    const token = getToken();
    if (!token) {
      setItems([]);
      setStatus('ready');
      return;
    }
    setStatus('loading');
    void Promise.all([
      apiClient.listRecommendedLessons(6, token),
      apiClient.listSessions({}, token).catch(() => [] as SessionListItem[]),
    ])
      .then(([rec, sessions]) => {
        setItems(Array.isArray(rec.items) ? rec.items : []);
        setMySessions(Array.isArray(sessions) ? sessions : []);
        setStatus('ready');
      })
      .catch((cause) => {
        setError(getErrorMessage(cause));
        setStatus('error');
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function enterAuditRoom(sessionId: string, wsToken: string, anonAlias: string) {
    sessionStorage.setItem(
      `comclass.audit.${sessionId}`,
      JSON.stringify({ sessionId, token: wsToken, anonAlias }),
    );
    setCodeTarget(null);
    navigate(`/sessions/${sessionId}/audit`);
  }

  async function enterEnrolled(session: SessionListItem) {
    const token = getToken();
    if (!token || busyId) return;
    setBusyId(session.id);
    try {
      const entered = await apiClient.enterSession(session.id, token);
      sessionStorage.setItem(
        `comclass.student.${session.id}`,
        JSON.stringify({ sessionId: session.id, token: entered.wsToken }),
      );
      navigate(`/sessions/${session.id}/student`);
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusyId(null);
    }
  }

  async function directAudit(lesson: RecommendedLesson) {
    const live = lesson.liveSession;
    if (!live || busyId) return;
    setBusyId(live.sessionId);
    setError('');
    try {
      const joined = await apiClient.joinAuditSession(live.sessionId, {});
      enterAuditRoom(live.sessionId, joined.wsToken, joined.anonAlias);
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusyId(null);
    }
  }

  async function submitCode() {
    const live = codeTarget?.liveSession;
    if (!live || busyId) return;
    setBusyId(live.sessionId);
    setCodeError('');
    try {
      const joined = await apiClient.joinAuditSession(
        live.sessionId,
        { code },
      );
      enterAuditRoom(live.sessionId, joined.wsToken, joined.anonAlias);
    } catch (cause) {
      setCodeError(
        getErrorMessage(cause).includes('旁聽碼')
          ? '旁聽碼不正確，請確認後再試'
          : '目前無法旁聽這堂課，請稍後再試',
      );
    } finally {
      setBusyId(null);
    }
  }

  function findEnrolledLiveSession(lessonId: string): SessionListItem | undefined {
    return mySessions.find(
      (s) =>
        s.lessonId === lessonId &&
        (s.status === 'live' || s.status === 'paused' || s.status === 'pre_class'),
    );
  }

  if (status === 'loading') return <Skeleton rows={3} label="載入推薦公開課" />;
  if (status === 'error') {
    return <ErrorState title="無法載入推薦公開課" message={error} onRetry={load} />;
  }
  if (items.length === 0) {
    return (
      <EmptyState
        title="目前沒有推薦課程"
        description="AI 推薦會依你的學習歷程整理適合的公開課，現在還沒有可推薦的課程。"
      />
    );
  }

  return (
    <div className="grid gap-3">
      {error ? (
        <p role="alert" className="text-body text-accent-warn">
          {error}
        </p>
      ) : null}
      <ul className="grid gap-3 sm:grid-cols-2">
        {items.map((lesson) => {
          const enrolledLive = findEnrolledLiveSession(lesson.lessonId);
          const live = lesson.liveSession;
          return (
            <li key={lesson.lessonId}>
              <Card flush className="flex h-full flex-col justify-between gap-3 p-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Chip>{lesson.matchLabel}</Chip>
                    {enrolledLive ? (
                      <StatusPill tone="live">已修課・上課中</StatusPill>
                    ) : live ? (
                      <StatusPill tone={live.auditRequired ? 'lock' : 'live'}>
                        {live.auditRequired ? '需旁聽碼' : '公開直入'}
                      </StatusPill>
                    ) : (
                      <Chip>尚未開課</Chip>
                    )}
                  </div>
                  <h3 className="mt-2 text-title font-bold text-text-primary">{lesson.title}</h3>
                  <p className="mt-1 text-meta text-text-secondary">
                    {lesson.subject}・{lesson.gradeBand}
                  </p>
                  <p className="mt-1 text-meta text-text-secondary">
                    {lesson.teacherDisplayName}・{lesson.orgName}
                  </p>
                  <p className="mt-1 text-meta text-text-secondary">
                    {LICENSE_LABELS[lesson.contentLicense] ?? lesson.contentLicense}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {enrolledLive ? (
                    <AppButton
                      variant="primary"
                      role="student"
                      loading={busyId === enrolledLive.id}
                      icon={<AppIcon icon={Radio} className="h-4 w-4" />}
                      onClick={() => void enterEnrolled(enrolledLive)}
                    >
                      進入課堂
                    </AppButton>
                  ) : live?.auditRequired ? (
                    <AppButton
                      variant="outline"
                      loading={busyId === live.sessionId}
                      onClick={() => {
                        setCodeTarget(lesson);
                        setCode('');
                        setCodeError('');
                      }}
                    >
                      輸入旁聽碼
                    </AppButton>
                  ) : live ? (
                    <AppButton
                      variant="primary"
                      role="student"
                      loading={busyId === live.sessionId}
                      icon={<AppIcon icon={Sparkles} className="h-4 w-4" />}
                      onClick={() => void directAudit(lesson)}
                    >
                      直接旁聽
                    </AppButton>
                  ) : null}
                </div>
              </Card>
            </li>
          );
        })}
      </ul>

      <Modal
        open={codeTarget !== null}
        onClose={() => setCodeTarget(null)}
        title="輸入旁聽碼"
        description={`「${codeTarget?.title ?? ''}」需要 6 位數旁聽碼才能進入旁聽教室。`}
      >
        <div className="grid gap-3">
          {codeError ? (
            <p id="rec-audit-code-error" role="alert" className="text-meta text-accent-warn">
              {codeError}
            </p>
          ) : null}
          <CodeInput
            value={code}
            onChange={setCode}
            invalid={codeError !== ''}
            describedBy={codeError ? 'rec-audit-code-error' : undefined}
          />
          <AppButton
            variant="primary"
            role="student"
            disabled={code.length !== 6}
            loading={busyId !== null}
            onClick={() => void submitCode()}
          >
            驗證並進入旁聽
          </AppButton>
        </div>
      </Modal>
    </div>
  );
}
