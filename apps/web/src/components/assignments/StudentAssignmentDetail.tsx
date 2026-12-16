import { useId, useState } from 'react';
import type {
  RubricSnapshot,
  StudentAssignmentDetail as StudentAssignmentDetailData,
  StudentAssignmentListItem,
  SubmissionVersion,
} from '@comclass/contracts';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { formatDueAt, LEVEL_LABELS } from '../../lib/assignment-labels.js';
import { AppIcon } from '../AppIcon.js';
import { Card } from '../ui/Card.js';
import { ModuleGate } from '../ui/ModuleGate.js';
import { StudentStatusPills } from './StudentAssignmentCard.js';
import { StudentSubmissionUploader } from './StudentSubmissionUploader.js';
import { SubmissionReceiptCard } from './SubmissionReceiptCard.js';
import { StudentPeerReviewPanel } from './StudentPeerReviewPanel.js';
import { StudentFeedbackPanel } from './StudentFeedbackPanel.js';
import { AddToPortfolioButton } from './AddToPortfolioButton.js';

export interface StudentAssignmentDetailProps {
  detail: StudentAssignmentDetailData;
  /** 上傳完成或加入歷程草稿後重新載入資料 */
  onRefresh?: () => void;
}

function pickReadyVersion(versions: SubmissionVersion[]): SubmissionVersion | null {
  let best: SubmissionVersion | null = null;
  for (const version of versions) {
    if (version.scanStatus !== 'ready') continue;
    if (!best || version.versionNo > best.versionNo) best = version;
  }
  return best;
}

/** 繳交前自檢用的評分標準（折疊） */
function RubricDisclosure({ snapshot }: { snapshot: RubricSnapshot }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const excellentLabel = `${LEVEL_LABELS.excellent}標準`;
  return (
    <Card>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="focus-ring flex min-h-12 w-full min-w-0 items-center justify-between gap-2 rounded-control text-left"
      >
        <span className="min-w-0 break-words text-title font-bold text-text-primary">
          查看本次作業評分標準（繳交前自檢）
        </span>
        <AppIcon icon={open ? ChevronUp : ChevronDown} />
      </button>
      {open ? (
        <div id={panelId} className="mt-3 grid min-w-0 gap-2">
          {snapshot.criteria.map((criterion) => {
            const excellent = criterion.levels.find((level) => level.key === 'excellent');
            return (
              <div key={criterion.id} className="min-w-0 rounded-tile bg-surface-panel p-3">
                <p className="min-w-0 break-words text-title font-bold text-text-primary">
                  {criterion.title}
                </p>
                {excellent ? (
                  <p className="mt-1 min-w-0 break-words text-body text-text-secondary">
                    {excellentLabel}：{excellent.description}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </Card>
  );
}

/**
 * 學生端作業詳情。
 *
 * 區塊順序固定：標題卡 → 評分標準 → 上傳 → 繳交證明 → 同儕互評 →
 * 已發布回饋 → 加入學習歷程草稿。隱私與安全訊息優先。
 */
export function StudentAssignmentDetail({ detail, onRefresh }: StudentAssignmentDetailProps) {
  const item = detail.item;
  const readyVersion = pickReadyVersion(detail.versions);
  const rubricSnapshot = item.rubricSnapshot;
  // 學生端資料目前未提供滿分欄位；有值時分數以「得分 / 滿分」呈現。
  const maxScore =
    (item as StudentAssignmentListItem & { maxScore?: number }).maxScore ?? null;
  const gradedVersion = readyVersion ?? item.latestVersion;

  return (
    <div className="grid min-w-0 gap-4">
      <Card>
        <div className="grid min-w-0 gap-2">
          <p className="min-w-0 truncate text-meta text-text-secondary" title={item.unitName ?? item.courseName}>
            {item.unitName?.trim() || item.courseName}
          </p>
          <h2 className="min-w-0 break-words text-h2 font-bold text-text-primary">{item.title}</h2>
          <p className="min-w-0 break-words text-body text-text-secondary">
            截止：{formatDueAt(item.dueAt)}
          </p>
          <StudentStatusPills item={item} />
          {item.description.trim().length > 0 ? (
            <p className="min-w-0 break-words text-body text-text-primary">{item.description}</p>
          ) : null}
        </div>
      </Card>

      {item.showRubricToStudents && rubricSnapshot ? (
        <RubricDisclosure snapshot={rubricSnapshot} />
      ) : null}

      {item.submissionStatus === 'returned' ? (
        <Card>
          <div className="grid min-w-0 gap-2">
            {item.returnReason ? (
              <p className="min-w-0 break-words text-body text-text-primary">
                老師的訂正說明：{item.returnReason}
              </p>
            ) : null}
            <p className="min-w-0 break-words text-body text-text-secondary">
              重新上傳並通過安全檢查後，就會回到已繳交狀態。
            </p>
          </div>
        </Card>
      ) : null}

      <Card>
        <div className="grid min-w-0 gap-3">
          <p className="text-title font-bold text-text-primary">
            {item.submissionStatus === 'returned' ? '重新繳交' : '繳交作業'}
          </p>
          <StudentSubmissionUploader
            distributionId={item.distributionId}
            onReady={onRefresh}
            onSubmitted={onRefresh}
          />
        </div>
      </Card>

      {readyVersion ? (
        <Card>
          <SubmissionReceiptCard
            fileName={readyVersion.fileName}
            uploadedAt={readyVersion.scannedAt ?? readyVersion.createdAt}
            fileSizeBytes={readyVersion.fileSizeBytes}
            assignmentTitle={item.title}
          />
        </Card>
      ) : null}

      <ModuleGate flag="peerReview">
        <StudentPeerReviewPanel distributionId={item.distributionId} />
      </ModuleGate>

      {item.published && detail.publishedGrade ? (
        <Card>
          <StudentFeedbackPanel
            grade={detail.publishedGrade}
            rubricSnapshot={rubricSnapshot}
            maxScore={maxScore}
            annotations={gradedVersion?.annotations ?? []}
            rotationDeg={gradedVersion?.rotationDeg ?? 0}
            versionId={gradedVersion?.id ?? null}
            versionMimeType={gradedVersion?.mimeType ?? null}
          />
        </Card>
      ) : null}

      <ModuleGate flag="portfolioDraft">
        {readyVersion ? (
          <Card>
            <AddToPortfolioButton
              distributionId={item.distributionId}
              hasReadyVersion={Boolean(readyVersion)}
            />
          </Card>
        ) : null}
      </ModuleGate>
    </div>
  );
}
