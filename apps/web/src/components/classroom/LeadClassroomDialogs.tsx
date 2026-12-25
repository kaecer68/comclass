import type { ProjectedRoomState, WhiteboardDocumentsResponse } from '@comclass/contracts';
import { Modal } from '../ui/Modal.js';
import { AppButton } from '../ui/AppButton.js';
import { ClassLinkDialog } from './ClassLinkDialog.js';
import { WhiteboardOverlay } from './WhiteboardOverlay.js';

export function LeadClassroomDialogs({
  state,
  auditCode,
  classLinkOpen,
  onClassLinkOpenChange,
  whiteboardOpen,
  onWhiteboardOpenChange,
  whiteboards,
  whiteboardToken,
  sessionToken,
  isOnline,
  flipOpen,
  onFlipOpenChange,
  students,
  readOnly,
  onSendCommand,
}: {
  state: ProjectedRoomState;
  auditCode: string | null;
  classLinkOpen: boolean;
  onClassLinkOpenChange: (open: boolean) => void;
  whiteboardOpen: boolean;
  onWhiteboardOpenChange: (open: boolean) => void;
  whiteboards: WhiteboardDocumentsResponse | null;
  whiteboardToken?: string;
  sessionToken?: string;
  isOnline: boolean;
  flipOpen: boolean;
  onFlipOpenChange: (open: boolean) => void;
  students: ProjectedRoomState['participants'];
  readOnly: boolean;
  onSendCommand: (type: string, payload: unknown) => void;
}) {
  return (
    <>
      <ClassLinkDialog
        open={classLinkOpen}
        onClose={() => onClassLinkOpenChange(false)}
        state={state}
        auditCode={auditCode}
        sessionToken={sessionToken}
      />
      <WhiteboardOverlay
        open={whiteboardOpen}
        onClose={() => onWhiteboardOpenChange(false)}
        whiteboards={whiteboards}
        activeBlockId={state.activeBlockId}
        token={whiteboardToken}
        userName="教師"
        theme={isOnline ? 'online' : 'general'}
      />
      <Modal
        open={flipOpen}
        onClose={() => onFlipOpenChange(false)}
        title="翻轉組長與小老師展示"
        description="讓學生上台展示作品或發言，課堂主控權仍由教師保留。"
      >
        <div className="grid gap-3">
          <p className="text-body text-text-secondary">
            選擇一位學生開啟發言權，或到「授課」分區將學生作品匿名投影分享；若要讓學生協同備課，可在班級名冊設為協同教師。
          </p>
          <ul className="grid max-h-72 gap-2 overflow-y-auto">
            {students.map((student) => {
              const isPresenter = state.flippedPresenter?.participantId === student.participantId;
              return (
                <li key={student.participantId} className="grid gap-2">
                  <AppButton
                    variant={student.speakingAllowed ? 'secondary' : 'outline'}
                    className="min-h-12 w-full justify-between"
                    disabled={readOnly}
                    onClick={() =>
                      onSendCommand('control.set_speaking', {
                        participantId: student.participantId,
                        allowed: !student.speakingAllowed,
                      })
                    }
                  >
                    <span>{student.displayName}</span>
                    <span className="text-meta">
                      {student.speakingAllowed ? '收回發言權' : '開放發言（翻轉展示）'}
                    </span>
                  </AppButton>
                  <AppButton
                    variant={isPresenter ? 'secondary' : 'outline'}
                    className="min-h-12 w-full justify-between"
                    disabled={readOnly}
                    onClick={() =>
                      onSendCommand(
                        'control.set_flipped_presenter',
                        isPresenter
                          ? { participantId: null }
                          : { participantId: student.participantId, enableDualView: true },
                      )
                    }
                  >
                    <span>{isPresenter ? '收回主控權' : '交接投影權（雙視窗）'}</span>
                  </AppButton>
                </li>
              );
            })}
          </ul>
        </div>
      </Modal>
    </>
  );
}
