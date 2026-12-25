import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { PublicLesson } from '@comclass/contracts';
import { apiClient, getErrorMessage } from '../../lib/api-client.js';
import { LICENSE_LABELS } from '../../lib/license-labels.js';
import { RoleShell } from '../../components/RoleShell.js';
import { SystemCapabilityGate } from '../../components/ui/SystemCapabilitiesGate.js';
import { Card, PageTitleCard } from '../../components/ui/Card.js';
import { Chip } from '../../components/ui/Chip.js';
import { AppButton } from '../../components/ui/AppButton.js';
import { Modal } from '../../components/ui/Modal.js';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/StateViews.js';

/**
 * 公開學習資源探索（R1 視覺規格 §5.4）。
 *
 * 學生唯讀頁：不得出現教案編輯、授權設定、複製改編、建立教案等任何教師控制項。
 */
export function StudentContentPage() {
  const [lessons, setLessons] = useState<PublicLesson[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<PublicLesson | null>(null);

  const load = useCallback(() => {
    setState('loading');
    void apiClient
      .listPublicLessonShelf({ limit: 24 }, null)
      .then((rows) => {
        setLessons(Array.isArray(rows) ? rows : []);
        setState('ready');
      })
      .catch((cause) => {
        setError(getErrorMessage(cause));
        setState('error');
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <RoleShell>
      <div className="grid gap-6">
        <PageTitleCard
          role="student"
          badge="學生唯讀探索"
          title="公開學習資源探索"
          description="瀏覽本校或同實例老師公開的教案與學習包；若想探索全台公開互動課程，請使用上方班聯網 Learn Hub。"
        />

        <SystemCapabilityGate flag="learnHub">
          <Card className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-title font-bold text-text-primary">班聯網 Learn Hub</p>
              <p className="mt-1 text-body text-text-secondary">免費公開互動課程，免登入即可試看。</p>
            </div>
            <Link
              to="/hub"
              className="inline-flex min-h-12 items-center justify-center rounded-control bg-role-student px-4 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
            >
              前往班聯網 Learn Hub 探索公開互動課程
            </Link>
          </Card>
        </SystemCapabilityGate>

        {state === 'loading' ? <Skeleton rows={3} label="載入公開學習資源" /> : null}
        {state === 'error' ? (
          <ErrorState title="無法載入公開學習資源" message={error} onRetry={load} />
        ) : null}
        {state === 'ready' && lessons.length === 0 ? (
          <EmptyState
            title="目前沒有本校公開教案"
            description="本校或同實例老師發布公開教案之後，這裡就會出現可瀏覽的內容；也可以到班聯網 Learn Hub 探索全台公開互動課程。"
          />
        ) : null}

        {state === 'ready' && lessons.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {lessons.map((lesson) => (
              <Card key={lesson.id} flush className="overflow-hidden">
                <div className="flex h-[68px] items-center justify-between gap-2 bg-role-student-soft px-4">
                  <span className="text-meta font-bold text-role-student-strong">
                    {lesson.subject}
                  </span>
                  <Chip surface="elevated">{lesson.gradeBand}</Chip>
                </div>
                <div className="p-4">
                  <p className="text-title font-bold text-text-primary">{lesson.title}</p>
                  <p className="mt-1 text-meta text-text-secondary">
                    {LICENSE_LABELS[lesson.contentLicense] ?? lesson.contentLicense}
                  </p>
                  <div className="mt-3">
                    <AppButton variant="secondary" onClick={() => setPreview(lesson)}>
                      開啟學習包
                    </AppButton>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        ) : null}
      </div>

      <Modal
        open={preview !== null}
        onClose={() => setPreview(null)}
        title={preview?.title ?? ''}
        description="公開教案摘要"
      >
        {preview ? (
          <dl className="grid gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <dt className="text-body text-text-secondary">科目</dt>
              <dd className="text-title font-bold text-text-primary">{preview.subject}</dd>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <dt className="text-body text-text-secondary">年級</dt>
              <dd className="text-title font-bold text-text-primary">{preview.gradeBand}</dd>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <dt className="text-body text-text-secondary">授權</dt>
              <dd className="text-title font-bold text-text-primary">
                {LICENSE_LABELS[preview.contentLicense] ?? preview.contentLicense}
              </dd>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <dt className="text-body text-text-secondary">版本</dt>
              <dd className="text-title font-bold text-text-primary">{preview.version}</dd>
            </div>
          </dl>
        ) : null}
      </Modal>
    </RoleShell>
  );
}
