import { useEffect, useState } from 'react';
import { GlassPanel } from '@comclass/ui';
import type { SessionListItem } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';

export function SchoolPortfoliosPage() {
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let active = true;
    void apiClient
      .listSessions({}, token)
      .then((rows) => {
        if (active) setSessions(rows);
      })
      .catch((cause) => {
        if (active) setError(getErrorMessage(cause));
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <RoleShell>
      <div className="grid gap-4">
        <GlassPanel className="rounded-3xl p-6">
          <p className="text-sm font-bold text-accent-primary">學校工作台</p>
          <h1 className="mt-1 text-3xl font-bold">全校課堂與學習歷程</h1>
          {error ? <p className="mt-2 text-sm text-accent-danger">{error}</p> : null}
        </GlassPanel>
        <GlassPanel className="rounded-2xl p-5">
          <div className="grid gap-2">
            {sessions.map((session) => (
              <div key={session.id} className="grid gap-2 rounded-xl bg-surface-panel p-3 md:grid-cols-[1fr_1fr_auto]">
                <span className="font-semibold">{session.lessonTitle}</span>
                <span className="text-sm text-text-secondary">{session.courseName ?? '未綁定班級'}</span>
                <span className="text-sm">{session.status}</span>
              </div>
            ))}
          </div>
        </GlassPanel>
      </div>
    </RoleShell>
  );
}
