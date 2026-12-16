import { useCallback, useEffect, useState } from 'react';
import type { StudentAssignmentListItem } from '@comclass/contracts';
import { apiClient, getErrorMessage } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';
import { PageTitleCard } from '../../components/ui/Card.js';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/StateViews.js';
import { useModuleFlags } from '../../components/ui/ModuleGate.js';
import { StudentAssignmentCard } from '../../components/assignments/StudentAssignmentCard.js';
import type { StudentPeerReviewProgress } from '../../components/assignments/StudentAssignmentCard.js';

export function StudentAssignmentsPage() {
  return (
    <RoleShell>
      <StudentAssignmentsContent />
    </RoleShell>
  );
}

function StudentAssignmentsContent() {
  const flags = useModuleFlags();
  const [items, setItems] = useState<StudentAssignmentListItem[] | null>(null);
  const [peerProgress, setPeerProgress] = useState<
    Record<string, StudentPeerReviewProgress | null>
  >({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiClient.listStudentAssignments();
      setItems(response.items);
      if (!flags.peerReview) {
        setPeerProgress({});
        return;
      }
      const entries = await Promise.all(
        response.items
          .filter((item) => item.peerReviewEnabled)
          .map(async (item) => {
            try {
              const reviews = await apiClient.getStudentPeerReviews(item.distributionId);
              const total = reviews.assignments.length;
              const completed = reviews.assignments.filter(
                (assignment) => assignment.status === 'completed',
              ).length;
              return [item.distributionId, { total, completed }] as const;
            } catch {
              return [item.distributionId, null] as const;
            }
          }),
      );
      setPeerProgress(Object.fromEntries(entries));
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [flags.peerReview]);

  useEffect(() => {
    void load();
  }, [load, reloadToken]);

  return (
    <div className="grid min-w-0 gap-4">
      <PageTitleCard
        role="student"
        badge="學生專屬空間"
        title="我的作業"
        description="老師指派的作業都在這裡，繳交、訂正與老師回饋都在同一頁完成。"
      />

      {loading ? (
        <Skeleton rows={3} label="作業列表載入中" />
      ) : error ? (
        <ErrorState
          title="作業列表載入失敗"
          message={error}
          onRetry={() => setReloadToken((value) => value + 1)}
        />
      ) : !items || items.length === 0 ? (
        <EmptyState title="目前沒有作業" description="老師指派作業後會出現在這裡。" />
      ) : (
        <ul className="grid min-w-0 gap-3">
          {items.map((item) => (
            <li key={item.distributionId} className="min-w-0">
              <StudentAssignmentCard
                item={item}
                peerReview={peerProgress[item.distributionId] ?? null}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
