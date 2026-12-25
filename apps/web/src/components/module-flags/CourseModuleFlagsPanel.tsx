import { useCallback, useEffect, useState } from 'react';
import { useToast } from '@comclass/ui';
import type { Course } from '@comclass/contracts';
import type { UpdateCourseModuleFlagsInput } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import {
  MODULE_FLAG_KEYS,
  toApiModuleFlagKey,
  toApiModuleFlags,
  toModuleFlags,
  toPartialModuleFlags,
} from '../../lib/module-flags.js';
import type { ModuleFlagKey, ModuleFlags } from '../../lib/module-flags.js';
import { Card } from '../ui/Card.js';
import { ErrorState, Skeleton } from '../ui/StateViews.js';
import { FlagSwitchRow } from './FlagSwitchRow.js';

/**
 * 教師：班級模組微調（M7.8 R3 視覺規格 §6.4）。
 *
 * - 14 鍵全顯示，標示「繼承全校預設」或「本班覆寫」。
 * - 恢復繼承以 resetKeys 送回。
 */
export function CourseModuleFlagsPanel({ courses }: { courses: Course[] }) {
  const toast = useToast();
  const token = getToken();
  const [courseId, setCourseId] = useState<string | null>(courses[0]?.id ?? null);
  const [defaults, setDefaults] = useState<ModuleFlags | null>(null);
  const [overrides, setOverrides] = useState<Partial<ModuleFlags>>({});
  const [effective, setEffective] = useState<ModuleFlags | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!courseId && courses[0]) setCourseId(courses[0].id);
  }, [courseId, courses]);

  const load = useCallback(async () => {
    if (!token || !courseId) return;
    setState('loading');
    try {
      const response = await apiClient.getCourseModuleFlags(courseId, token);
      setDefaults(toModuleFlags(response.defaultModuleFlags));
      // 只保留伺服器實際回傳的覆寫鍵；補滿 14 鍵會讓每張卡都誤標「本班覆寫」。
      setOverrides(toPartialModuleFlags(response.courseModuleFlags ?? {}));
      setEffective(toModuleFlags(response.effectiveModuleFlags));
      setState('ready');
      setError(null);
    } catch (cause) {
      setError(getErrorMessage(cause));
      setState('error');
    }
  }, [courseId, token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggle(flagKey: ModuleFlagKey, next: boolean) {
    if (!token || !courseId) return;
    const previous = overrides;
    const optimistic = { ...overrides, [flagKey]: next };
    setOverrides(optimistic);
    setEffective((current) => (current ? { ...current, [flagKey]: next } : current));
    try {
      const response = await apiClient.updateCourseModuleFlags(
        courseId,
        {
          moduleFlags: toApiModuleFlags({ [flagKey]: next }) as UpdateCourseModuleFlagsInput['moduleFlags'],
        },
        token,
      );
      setOverrides(toPartialModuleFlags(response.courseModuleFlags ?? {}));
      setEffective(toModuleFlags(response.effectiveModuleFlags));
    } catch (cause) {
      setOverrides(previous);
      toast.show({ title: '設定失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function reset(flagKey: ModuleFlagKey) {
    if (!token || !courseId) return;
    const previous = overrides;
    const optimistic = { ...overrides };
    delete optimistic[flagKey];
    setOverrides(optimistic);
    try {
      const response = await apiClient.updateCourseModuleFlags(
        courseId,
        { moduleFlags: {}, resetKeys: [toApiModuleFlagKey(flagKey)] },
        token,
      );
      setOverrides(toPartialModuleFlags(response.courseModuleFlags ?? {}));
      setEffective(toModuleFlags(response.effectiveModuleFlags));
      toast.show({ title: '已恢復繼承學校預設', variant: 'success' });
    } catch (cause) {
      setOverrides(previous);
      toast.show({ title: '恢復失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  return (
    <Card className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-h2 font-bold text-text-primary">班級模組微調</h2>
          <p className="mt-1 text-body text-text-secondary">
            預設繼承學校設定；針對個別班級可覆寫開關。
          </p>
        </div>
      </div>

      {courses.length > 0 ? (
        <div role="group" aria-label="選擇班級" className="mt-3 flex flex-wrap gap-2">
          {courses.map((course) => (
            <button
              key={course.id}
              type="button"
              aria-pressed={courseId === course.id}
              onClick={() => setCourseId(course.id)}
              className="inline-flex min-h-12 items-center rounded-full border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary aria-pressed:border-role-teacher aria-pressed:bg-surface-elevated aria-pressed:text-role-teacher-strong"
            >
              {course.name}
            </button>
          ))}
        </div>
      ) : null}

      {state === 'loading' ? <Skeleton rows={5} label="載入班級模組設定" /> : null}
      {state === 'error' ? (
        <ErrorState title="無法載入班級模組設定" message={error ?? ''} onRetry={() => void load()} />
      ) : null}

      {state === 'ready' && effective ? (
        <div className="mt-3 grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(320px,1fr))]">
          {MODULE_FLAG_KEYS.map((flagKey) => {
            const isOverridden = Object.prototype.hasOwnProperty.call(overrides, flagKey);
            return (
              <FlagSwitchRow
                key={flagKey}
                flagKey={flagKey}
                checked={Boolean(effective[flagKey])}
                source={isOverridden ? 'override' : 'inherit'}
                onToggle={(key, next) => void toggle(key, next)}
                onReset={(key) => void reset(key)}
              />
            );
          })}
        </div>
      ) : null}

      {state === 'ready' && defaults ? (
        <p className="mt-3 text-meta text-text-secondary">
          「學習交流社群」與「學生發起同班小組討論」會影響班級的社群功能是否可用。
        </p>
      ) : null}
    </Card>
  );
}
