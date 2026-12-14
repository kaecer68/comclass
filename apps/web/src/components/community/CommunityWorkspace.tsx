import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '@comclass/ui';
import { Megaphone, Search, UserPlus } from 'lucide-react';
import { RoleShell } from '../RoleShell.js';
import { Card, SectionHeader } from '../ui/Card.js';
import { AppButton } from '../ui/AppButton.js';
import { EmptyState } from '../ui/StateViews.js';
import { StartClassDialog } from '../home/StartClassDialog.js';
import { AppIcon } from '../AppIcon.js';

/**
 * 學習交流社群（R1 視覺規格 §5.3）。
 *
 * 權限裁切（SSOT §4）：教師有「通訊錄選員開會／群組立即開課／公告派發」，
 * 學生只有群組討論、提問與傳檔 —— 學生的 DOM 裡不得存在教師控制項。
 *
 * 後端尚無群組／訊息 API（R1 §9 缺口 3），本頁先交付骨架、權限裁切與空狀態。
 */
export function CommunityWorkspace({ role }: { role: 'teacher' | 'student' }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [startOpen, setStartOpen] = useState(false);
  const isTeacher = role === 'teacher';

  return (
    <RoleShell>
      <div className="grid gap-4 md:grid-cols-[280px_1fr]">
        <Card className="min-w-0">
          <SectionHeader title="交流群組" />
          <label className="sr-only" htmlFor="community-group-search">
            搜尋群組
          </label>
          <input
            id="community-group-search"
            aria-label="搜尋群組"
            className="mt-3 min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-canvas px-3 text-title"
            placeholder="搜尋群組"
            type="search"
          />
          <div className="mt-3">
            <EmptyState
              title="還沒有交流群組"
              description="上完課後會自動建立該課的交流群組。"
              icon={<AppIcon icon={Search} className="h-7 w-7" />}
            />
          </div>
        </Card>

        <Card className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-h2 font-bold text-text-primary">群組對話</h2>
            {isTeacher ? (
              <div className="flex flex-wrap gap-2">
                <AppButton
                  variant="outline"
                  icon={<AppIcon icon={UserPlus} className="h-5 w-5" />}
                  onClick={() => navigate('/teacher/students')}
                >
                  通訊錄選員開會
                </AppButton>
                <AppButton
                  variant="primary"
                  role="teacher"
                  onClick={() => setStartOpen(true)}
                >
                  群組立即開課
                </AppButton>
                <AppButton
                  variant="outline"
                  icon={<AppIcon icon={Megaphone} className="h-5 w-5" />}
                  onClick={() =>
                    toast.show({
                      title: '群組公告即將推出',
                      description: '公告派發功能正在準備，先用課堂公告通知同學。',
                      variant: 'error',
                    })
                  }
                >
                  公告派發
                </AppButton>
              </div>
            ) : null}
          </div>
          <div className="mt-3">
            <EmptyState
              title="還沒有交流群組"
              description="上完課後會自動建立該課的交流群組。"
              action={
                isTeacher ? (
                  <AppButton
                    variant="outline"
                    onClick={() => navigate('/teacher/sessions')}
                  >
                    前往課堂管理
                  </AppButton>
                ) : null
              }
            />
          </div>
        </Card>
      </div>

      {isTeacher ? (
        <StartClassDialog open={startOpen} onClose={() => setStartOpen(false)} role="teacher" />
      ) : null}
    </RoleShell>
  );
}
