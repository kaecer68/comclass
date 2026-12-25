import { useState } from 'react';
import { useToast } from '@comclass/ui';
import { NotebookPen } from 'lucide-react';
import { apiClient, getErrorMessage } from '../../lib/api-client.js';
import { AppIcon } from '../AppIcon.js';
import { AppButton } from '../ui/AppButton.js';

export interface AddToPortfolioButtonProps {
  distributionId: string;
  /** 是否已有通過安全檢查的版本；沒有時整顆按鈕不渲染 */
  hasReadyVersion: boolean;
}

/**
 * 加入學習歷程草稿。
 *
 * - 僅在學習歷程草稿模組開啟且已有通過安全檢查的版本時出現。
 * - 成功後按鈕變成停用狀態並顯示完成標記；失敗可重試。
 */
export function AddToPortfolioButton({
  distributionId,
  hasReadyVersion,
}: AddToPortfolioButtonProps) {
  const toast = useToast();
  const [added, setAdded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!hasReadyVersion) return null;

  async function handleAdd() {
    setLoading(true);
    setError(null);
    try {
      await apiClient.exportAssignmentPortfolio(distributionId);
      setAdded(true);
      toast.show({ title: '已加入學習歷程草稿', variant: 'success' });
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid min-w-0 gap-2">
      <AppButton
        variant="outline"
        role="student"
        icon={<AppIcon icon={NotebookPen} />}
        loading={loading}
        disabled={added}
        onClick={() => void handleAdd()}
      >
        {added ? '已加入學習歷程草稿 ✓' : '加入學習歷程草稿'}
      </AppButton>
      {error ? (
        <div role="alert" className="grid min-w-0 gap-2">
          <p className="min-w-0 break-words text-body font-semibold text-text-primary">{error}</p>
          <div className="min-w-0">
            <AppButton variant="outline" onClick={() => void handleAdd()}>
              重試
            </AppButton>
          </div>
        </div>
      ) : null}
    </div>
  );
}
