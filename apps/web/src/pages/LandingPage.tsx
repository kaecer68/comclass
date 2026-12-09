import { Link } from 'react-router-dom';
import { GlassPanel } from '@comclass/ui';

const ENTRIES = [
  {
    to: '/login?role=teacher',
    badge: '教師／學校登入',
    description: '教師與學校管理員由此進入工作台，管理班級、教案與課堂。',
    className: 'bg-surface-panel',
  },
  {
    to: '/login?role=student',
    badge: '學生進班',
    description: '學生使用 6 碼班級代碼或實名登入，進入翻轉學習課堂。',
    className: 'bg-surface-panel',
  },
  {
    to: '/projector',
    badge: '教室大屏配對',
    description: '以 6 碼配對碼連結教室大屏，全螢幕顯示課堂內容。',
    className: 'bg-surface-panel',
  },
  {
    to: '/login?role=parent',
    badge: '家長登入',
    description: '家長登入後查看已核准孩子的班級與課堂摘要。',
    className: 'bg-surface-panel',
  },
];

export function LandingPage() {
  return (
    <main className="min-h-screen bg-surface-canvas px-4 py-10 text-text-primary">
      <section className="mx-auto grid max-w-6xl gap-6">
        <GlassPanel className="rounded-3xl p-8 text-center">
          <p className="text-lg font-bold text-accent-primary">ComClass</p>
          <h1 className="mt-2 text-4xl font-bold">多角色課堂與課程骨幹</h1>
          <p className="mt-3 text-text-secondary">
            依角色自動分流：學校、教師、學生、家長各入其工作台。
          </p>
        </GlassPanel>

        <div className="grid gap-4 md:grid-cols-2">
          {ENTRIES.map((entry) => (
            <Link key={entry.to} to={entry.to} className="block">
              <div className={`grid min-h-24 gap-2 rounded-2xl border border-border-subtle p-5 ${entry.className}`}>
                <span className="text-2xl font-bold">{entry.badge}</span>
                <span className="text-sm text-text-secondary">{entry.description}</span>
              </div>
            </Link>
          ))}
        </div>

        <GlassPanel className="rounded-2xl p-5">
          <p className="text-sm font-semibold text-text-secondary">
            舊路徑相容：`/admin` 會轉導至 `/school`；`/lessons/new` 會轉導至 `/teacher/lessons/new`；`/join` 保持免登入匿名進班。
          </p>
        </GlassPanel>
      </section>
    </main>
  );
}
