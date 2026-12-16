import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Course } from '@comclass/contracts';
import { Plus } from 'lucide-react';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';
import { PageTitleCard } from '../../components/ui/Card.js';
import { AppButton } from '../../components/ui/AppButton.js';
import { AppIcon } from '../../components/AppIcon.js';
import { useModuleFlags } from '../../components/ui/ModuleGate.js';
import { AssignmentListView } from '../../components/assignments/AssignmentListView.js';
import { CreateAssignmentDrawer } from '../../components/assignments/CreateAssignmentDrawer.js';
import { GradingWorkbench } from '../../components/assignments/GradingWorkbench.js';
import { CourseGradebookPanel } from '../../components/assignments/CourseGradebookPanel.js';
import { PeerReviewGovernancePanel } from '../../components/assignments/PeerReviewGovernancePanel.js';
import { cx } from '../../components/ui/cx.js';

type TeacherTab = 'grading' | 'gradebook' | 'peer';

const TABS: Array<{ key: TeacherTab; label: string }> = [
  { key: 'grading', label: '批改工作台' },
  { key: 'gradebook', label: '平時成績冊' },
  { key: 'peer', label: '同儕互評監控' },
];

/**
 * 教師端作業與評量（/teacher/assignments）。
 * 指派作業、批改、成績冊與同儕互評都在這裡。
 */
export function TeacherAssignmentsPage() {
  const flags = useModuleFlags();
  const [items, setItems] = useState<Awaited<ReturnType<typeof apiClient.listTeacherAssignments>>['items']>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string | null>(null);
  const [selectedDistributionId, setSelectedDistributionId] = useState<string | null>(null);
  const [tab, setTab] = useState<TeacherTab>('grading');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const load = useCallback(() => {
    const token = getToken();
    if (!token) return;
    let active = true;
    setLoading(true);
    setError(null);
    void apiClient
      .listTeacherAssignments(token)
      .then((response) => {
        if (!active) return;
        setItems(response.items);
        setSelectedAssignmentId((current) => {
          if (current && response.items.some((item) => item.id === current)) return current;
          return response.items[0]?.id ?? null;
        });
      })
      .catch((caught) => {
        if (active) setError(getErrorMessage(caught));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    void apiClient
      .listCourses(token)
      .then((response) => {
        if (active) setCourses(response);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [reloadToken]);

  useEffect(() => load(), [load]);

  const selectedAssignment = useMemo(
    () => items.find((item) => item.id === selectedAssignmentId) ?? null,
    [items, selectedAssignmentId],
  );

  useEffect(() => {
    if (!selectedAssignment) return;
    const first = selectedAssignment.distributions[0]?.distribution.id ?? null;
    setSelectedDistributionId((current) => {
      if (current && selectedAssignment.distributions.some((d) => d.distribution.id === current)) {
        return current;
      }
      return first;
    });
  }, [selectedAssignment]);

  const selectedDistribution = useMemo(
    () =>
      selectedAssignment?.distributions.find((d) => d.distribution.id === selectedDistributionId) ?? null,
    [selectedAssignment, selectedDistributionId],
  );

  const showPeerTab = Boolean(flags.peerReview && selectedAssignment?.peerReviewEnabled);
  const tabs = TABS.filter((item) => item.key !== 'peer' || showPeerTab);

  return (
    <RoleShell>
      <div className="grid min-w-0 gap-4">
        <PageTitleCard
          role="teacher"
          badge="班級管理"
          title="作業與評量"
          description="指派作業、批改、成績冊與同儕互評都在這裡。"
          action={
            <AppButton
              variant="primary"
              icon={<AppIcon icon={Plus} />}
              onClick={() => setDrawerOpen(true)}
            >
              ＋ 指派新作業
            </AppButton>
          }
        />

        <AssignmentListView
          items={items}
          selectedId={selectedAssignmentId}
          onSelect={(assignmentId) => setSelectedAssignmentId(assignmentId)}
          loading={loading}
          error={error}
          onRetry={() => setReloadToken((value) => value + 1)}
          onCreate={() => setDrawerOpen(true)}
        />

        {selectedAssignment && selectedAssignment.distributions.length > 1 ? (
          <div role="group" aria-label="切換班級" className="flex min-w-0 flex-wrap gap-2">
            {selectedAssignment.distributions.map((item) => {
              const active = item.distribution.id === selectedDistributionId;
              return (
                <button
                  key={item.distribution.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedDistributionId(item.distribution.id)}
                  className={cx(
                    'inline-flex min-h-12 items-center rounded-full border px-4 text-body font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                    active
                      ? 'border-role-teacher bg-role-teacher-soft text-role-teacher-strong'
                      : 'border-border-control bg-surface-elevated text-text-primary',
                  )}
                >
                  {item.distribution.courseName ?? '班級'}
                </button>
              );
            })}
          </div>
        ) : null}

        <div role="tablist" aria-label="作業與評量分區" className="flex min-w-0 flex-wrap gap-2">
          {tabs.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              id={`tab-${item.key}`}
              aria-selected={tab === item.key}
              aria-controls={`panel-${item.key}`}
              onClick={() => setTab(item.key)}
              className={cx(
                'inline-flex min-h-12 items-center rounded-full border px-4 text-body font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                tab === item.key
                  ? 'border-role-teacher bg-role-teacher-soft text-role-teacher-strong'
                  : 'border-border-control bg-surface-elevated text-text-primary',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'grading' ? (
          <div role="tabpanel" id="panel-grading" aria-labelledby="tab-grading" className="grid min-w-0 gap-4">
            {selectedDistribution ? (
              <GradingWorkbench
                key={selectedDistribution.distribution.id}
                distributionId={selectedDistribution.distribution.id}
                onChanged={() => setReloadToken((value) => value + 1)}
              />
            ) : (
              <p className="text-body text-text-secondary">請先選擇一份作業開始批改。</p>
            )}
          </div>
        ) : null}

        {tab === 'gradebook' ? (
          <div role="tabpanel" id="panel-gradebook" aria-labelledby="tab-gradebook" className="grid min-w-0 gap-4">
            {selectedDistribution ? (
              <CourseGradebookPanel
                courseId={selectedDistribution.distribution.courseId}
                courseName={selectedDistribution.distribution.courseName ?? undefined}
              />
            ) : (
              <p className="text-body text-text-secondary">請先選擇一份作業查看成績冊。</p>
            )}
          </div>
        ) : null}

        {tab === 'peer' && showPeerTab && selectedDistribution ? (
          <div role="tabpanel" id="panel-peer" aria-labelledby="tab-peer" className="grid min-w-0 gap-4">
            <PeerReviewGovernancePanel
              distributionId={selectedDistribution.distribution.id}
              assignmentTitle={selectedAssignment?.title ?? ''}
              peerReviewCount={selectedAssignment?.peerReviewCount ?? 2}
            />
          </div>
        ) : null}

        <CreateAssignmentDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          courses={courses}
          onCreated={(assignment) => {
            setSelectedAssignmentId(assignment.id);
            setReloadToken((value) => value + 1);
          }}
        />
      </div>
    </RoleShell>
  );
}
