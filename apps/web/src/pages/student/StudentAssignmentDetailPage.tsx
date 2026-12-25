import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { StudentAssignmentDetail as StudentAssignmentDetailData } from '@comclass/contracts';
import { ArrowLeft } from 'lucide-react';
import { apiClient, getErrorMessage } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';
import { AppIcon } from '../../components/AppIcon.js';
import { ErrorState, Skeleton } from '../../components/ui/StateViews.js';
import { StudentAssignmentDetail } from '../../components/assignments/StudentAssignmentDetail.js';

export function StudentAssignmentDetailPage() {
  const { distributionId } = useParams<{ distributionId: string }>();
  return (
    <RoleShell>
      <StudentAssignmentDetailContent distributionId={distributionId ?? ''} />
    </RoleShell>
  );
}

function StudentAssignmentDetailContent({ distributionId }: { distributionId: string }) {
  const [detail, setDetail] = useState<StudentAssignmentDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const load = useCallback(async () => {
    if (!distributionId) {
      setLoading(false);
      setError('找不到這份作業');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await apiClient.getStudentDistribution(distributionId);
      setDetail(response);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [distributionId]);

  useEffect(() => {
    void load();
  }, [load, reloadToken]);

  return (
    <div className="grid min-w-0 gap-4">
      <Link
        to="/student/assignments"
        className="focus-ring inline-flex min-h-12 min-w-0 items-center gap-2 self-start rounded-control px-2 text-body font-semibold text-text-primary"
      >
        <AppIcon icon={ArrowLeft} />
        返回我的作業
      </Link>

      {loading ? (
        <Skeleton rows={3} label="作業詳情載入中" />
      ) : error ? (
        <ErrorState
          title="作業詳情載入失敗"
          message={error}
          onRetry={() => setReloadToken((value) => value + 1)}
        />
      ) : detail ? (
        <StudentAssignmentDetail detail={detail} onRefresh={() => void load()} />
      ) : null}
    </div>
  );
}
