import { useNavigate } from 'react-router-dom';
import { MonitorPlay, Presentation, Users } from 'lucide-react';
import { useModuleFlags } from '../ui/ModuleGate.js';
import { Modal } from '../ui/Modal.js';
import { Row } from '../ui/Card.js';
import { AppIcon } from '../AppIcon.js';
import { AppButton } from '../ui/AppButton.js';

/**
 * 【立即開課】彈窗（R1 視覺規格 §5.2）。
 *
 * 權限裁切（SSOT §4）：
 * - 教師：一般教室／線上教室（remote_video 關閉時不渲染）／制定教課計畫・選教案
 * - 學生：只有小組教室投影展示／發起同學線上討論室，且不得出現「制定教課計畫」
 * - 學生端後端尚未支援開課，顯示降級說明卡，不假造功能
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

  function go(path: string) {
    onClose();
    navigate(path);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="立即開課"
      description={
        role === 'teacher'
          ? '選擇這一堂課要用哪一種教室。'
          : '翻轉小老師可以選擇這兩種形式。'
      }
    >
      {role === 'teacher' ? (
        <ul className="grid gap-2">
          <li>
            <Row
              title="一般教室（軟體廣播＋LMS）"
              meta="教室現場授課、廣播投影與線上測驗"
              onClick={() => go('/teacher/sessions')}
              trailing={<AppIcon icon={MonitorPlay} className="h-6 w-6 text-text-secondary" />}
            />
          </li>
          {flags.remoteVideo ? (
            <li>
              <Row
                title="線上教室（多方視訊會議）"
                meta="線上同步授課與遠距同學"
                onClick={() => go('/teacher/sessions')}
                trailing={<AppIcon icon={Users} className="h-6 w-6 text-text-secondary" />}
              />
            </li>
          ) : null}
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
