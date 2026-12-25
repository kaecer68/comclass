import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessagesSquare } from 'lucide-react';
import type { CommunityGroup } from '@comclass/contracts';
import { apiClient, getToken } from '../../lib/api-client.js';
import { Card } from '../ui/Card.js';
import { AppIcon } from '../AppIcon.js';

function latestTime(group: CommunityGroup): number {
  const times = [
    group.lastMessage?.createdAt,
    group.pinnedAnnouncement?.createdAt,
  ]
    .filter((value): value is string => Boolean(value))
    .map((value) => Date.parse(value))
    .filter((value) => Number.isFinite(value));
  return times.length > 0 ? Math.max(...times) : 0;
}

function previewOf(group: CommunityGroup): string {
  const last = group.lastMessage;
  const pin = group.pinnedAnnouncement;
  if (last && pin) {
    const lastTime = Date.parse(last.createdAt);
    const pinTime = Date.parse(pin.createdAt);
    if (Number.isFinite(pinTime) && (!Number.isFinite(lastTime) || pinTime > lastTime)) {
      return `置頂公告：${pin.content.replace(/\s+/g, ' ').trim()}`;
    }
    return `最新訊息：${last.content.replace(/\s+/g, ' ').trim()}`;
  }
  if (pin) return `置頂公告：${pin.content.replace(/\s+/g, ' ').trim()}`;
  if (last) return `最新訊息：${last.content.replace(/\s+/g, ' ').trim()}`;
  return '目前還沒有訊息，歡迎開始交流。';
}

/**
 * 教師／學生工作台的「學習交流社群（學習版 LINE）」顯性化卡片。
 * API 呼叫失敗或模組關閉時靜默降級，不影響工作台其他內容。
 */
export function CommunityPulseCard({ role }: { role: 'teacher' | 'student' }) {
  const [groups, setGroups] = useState<CommunityGroup[] | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    const maybeLoader = (
      apiClient as unknown as {
        listCommunityGroups?: (authToken?: string | null) => Promise<unknown>;
      }
    ).listCommunityGroups;
    if (typeof maybeLoader !== 'function') return;
    let cancelled = false;
    void maybeLoader(token)
      .then((response) => {
        if (cancelled) return;
        if (
          !response ||
          typeof response !== 'object' ||
          !('enabled' in response) ||
          !('groups' in response)
        ) {
          setGroups(null);
          return;
        }
        const data = response as { enabled?: unknown; groups?: unknown };
        if (data.enabled === false) {
          setGroups(null);
          return;
        }
        if (!Array.isArray(data.groups)) {
          setGroups(null);
          return;
        }
        setGroups(data.groups as CommunityGroup[]);
      })
      .catch(() => {
        if (!cancelled) setGroups(null);
      });
    return () => {
      cancelled = true;
    };
  }, [role]);

  if (!groups) return null;

  const sorted = [...groups].sort((left, right) => {
    const unreadDiff = (right.unreadCount > 0 ? 1 : 0) - (left.unreadCount > 0 ? 1 : 0);
    if (unreadDiff !== 0) return unreadDiff;
    return latestTime(right) - latestTime(left);
  });
  const topGroups = sorted.slice(0, 3);
  const unreadTotal = groups.reduce((sum, group) => sum + (group.unreadCount ?? 0), 0);
  const isTeacher = role === 'teacher';
  const href = isTeacher ? '/teacher/community' : '/student/community';
  const roleSoft = isTeacher ? 'bg-role-teacher-soft text-role-teacher-strong' : 'bg-role-student-soft text-role-student-strong';
  const unreadPill = isTeacher ? 'bg-role-teacher text-on-accent' : 'bg-role-student text-on-accent';
  const emptyText = isTeacher
    ? '課後自動延續班級群組，集中討論、傳檔、發公告，也可直接從群組一鍵開課。'
    : '課後提問、檔案與老師公告集中處，不用另外加群組也不怕漏掉訊息。';

  return (
    <Card aria-label="學習交流社群（學習版 LINE）" className="grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-tile ${roleSoft}`}
          >
            <AppIcon icon={MessagesSquare} className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <h2 className="text-h2 font-bold text-text-primary">
              學習交流社群（學習版 LINE）
            </h2>
            <p className="mt-1 text-body text-text-secondary">
              {isTeacher
                ? '課後自動延續班級交流群組，討論、傳檔與公告集中一處。'
                : '課後提問、檔案與老師公告都在這裡，不用另外加群組。'}
            </p>
          </div>
        </div>
        {unreadTotal > 0 ? (
          <span
            data-testid="community-pulse-unread"
            className={`inline-flex min-h-8 items-center rounded-full px-3 text-meta font-bold ${unreadPill}`}
          >
            {unreadTotal} 則未讀
          </span>
        ) : null}
      </div>

      {topGroups.length === 0 ? (
        <p className="rounded-tile bg-surface-panel px-3 py-3 text-body text-text-secondary">
          {emptyText}
        </p>
      ) : (
        <ul className="grid gap-2">
          {topGroups.map((group) => (
            <li
              key={group.id}
              className="grid gap-1 rounded-tile border border-border-subtle bg-surface-canvas px-3 py-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 truncate text-title font-bold text-text-primary">
                  {group.name}
                </span>
                <span className="flex shrink-0 items-center gap-2 text-meta text-text-secondary">
                  <span>成員 {group.memberCount} 人</span>
                  {group.unreadCount > 0 ? (
                    <span className={`rounded-full px-2 py-0.5 font-bold ${unreadPill}`}>
                      {group.unreadCount} 則未讀
                    </span>
                  ) : null}
                </span>
              </div>
              <p className="truncate text-body text-text-secondary">{previewOf(group)}</p>
            </li>
          ))}
        </ul>
      )}

      <div>
        <Link
          to={href}
          className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-control bg-accent-primary px-5 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text"
        >
          前往學習交流社群
        </Link>
      </div>
    </Card>
  );
}
