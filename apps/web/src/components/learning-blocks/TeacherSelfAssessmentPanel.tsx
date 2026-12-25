import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import type { Course, TeacherCourseConceptStats, TeacherSelfAssessment } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { AppIcon } from '../AppIcon.js';
import { AppButton } from '../ui/AppButton.js';
import { Card } from '../ui/Card.js';
import { Chip, StatusPill } from '../ui/Chip.js';
import { EmptyState, ErrorState, Skeleton } from '../ui/StateViews.js';
import { ConceptHotspotList } from './ConceptHotspotList.js';
import { SelfAssessmentEditorModal } from './SelfAssessmentEditorModal.js';
import { cx } from '../ui/cx.js';

export function TeacherSelfAssessmentPanel({ courses: providedCourses }: { courses?: Course[] }) {
  const [internalCourses, setInternalCourses] = useState<Course[]>([]);
  const [coursesLoading, setCoursesLoading] = useState(!providedCourses);
  const [coursesError, setCoursesError] = useState<string | null>(null);
  const [courseId, setCourseId] = useState('');
  const [assessments, setAssessments] = useState<TeacherSelfAssessment[] | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stats, setStats] = useState<TeacherCourseConceptStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [statsReload, setStatsReload] = useState(0);
  const [editorOpen, setEditorOpen] = useState(false);

  const courses = providedCourses ?? internalCourses;

  useEffect(() => {
    if (providedCourses) return;
    const token = getToken();
    if (!token) {
      setCoursesLoading(false);
      return;
    }
    let active = true;
    setCoursesLoading(true);
    setCoursesError(null);
    void apiClient
      .listCourses(token)
      .then((rows) => {
        if (!active) return;
        setInternalCourses(rows);
        setCourseId((current) => current || rows[0]?.id || '');
      })
      .catch((caught) => {
        if (active) setCoursesError(getErrorMessage(caught));
      })
      .finally(() => {
        if (active) setCoursesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [providedCourses]);

  useEffect(() => {
    if (courses.length === 0) return;
    setCourseId((current) => (courses.some((course) => course.id === current) ? current : courses[0]!.id));
  }, [courses]);

  useEffect(() => {
    if (!courseId) {
      setAssessments(null);
      return;
    }
    const token = getToken();
    if (!token) return;
    let active = true;
    setListLoading(true);
    setListError(null);
    void apiClient
      .listTeacherSelfAssessments(courseId, token)
      .then((response) => {
        if (!active) return;
        setAssessments(response.items);
        setSelectedId((current) => {
          if (current && response.items.some((item) => item.id === current)) return current;
          return response.items[0]?.id ?? null;
        });
      })
      .catch((caught) => {
        if (active) setListError(getErrorMessage(caught));
      })
      .finally(() => {
        if (active) setListLoading(false);
      });
    return () => {
      active = false;
    };
  }, [courseId, reloadToken]);

  useEffect(() => {
    if (!courseId || !selectedId) {
      setStats(null);
      return;
    }
    const token = getToken();
    if (!token) return;
    let active = true;
    setStatsLoading(true);
    setStatsError(null);
    void apiClient
      .getConceptStats(courseId, selectedId, token)
      .then((result) => {
        if (active) setStats(result);
      })
      .catch((caught) => {
        if (active) setStatsError(getErrorMessage(caught));
      })
      .finally(() => {
        if (active) setStatsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [courseId, selectedId, statsReload]);

  const selected = (assessments ?? []).find((item) => item.id === selectedId) ?? null;

  return (
    <section aria-label="概念自我評測與班級匿名熱點" className="grid min-w-0 gap-4">
      <div className="grid min-w-0 gap-1">
        <h2 className="text-h2 font-bold text-text-primary">概念自我評測與班級匿名熱點</h2>
        <p className="break-words text-body text-text-secondary">
          老師看得到全班哪個觀念最易卡關，但永遠看不到個人單題錯誤。
        </p>
      </div>

      {coursesLoading ? (
        <Skeleton rows={2} label="班級資料載入中" />
      ) : coursesError ? (
        <ErrorState title="載入班級失敗" message={coursesError} />
      ) : courses.length === 0 ? (
        <EmptyState
          title="請先選擇班級"
          description="選一個班級就能建立自我評測或查看匿名熱點。"
        />
      ) : (
        <>
          <div role="group" aria-label="選擇評測班級" className="flex min-w-0 flex-wrap gap-2">
            {courses.map((course) => {
              const active = course.id === courseId;
              return (
                <button
                  key={course.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setCourseId(course.id);
                    setSelectedId(null);
                    setStats(null);
                  }}
                  className={cx(
                    'inline-flex min-h-12 min-w-12 items-center rounded-full border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                    active && 'border-role-teacher bg-surface-elevated font-bold text-role-teacher-strong',
                  )}
                >
                  {course.name}
                </button>
              );
            })}
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <AppButton
              variant="outline"
              icon={<AppIcon icon={Plus} />}
              disabled={!courseId}
              onClick={() => setEditorOpen(true)}
            >
              ＋ 新增自我評測
            </AppButton>
          </div>

          {listLoading ? (
            <Skeleton rows={2} label="自我評測載入中" />
          ) : listError ? (
            <ErrorState
              title="載入自我評測失敗"
              message={listError}
              onRetry={() => setReloadToken((value) => value + 1)}
            />
          ) : !assessments || assessments.length === 0 ? (
            <EmptyState
              title="還沒有自我評測題組"
              description="按「＋ 新增自我評測」建立第一份。"
            />
          ) : (
            <div className="grid min-w-0 gap-4 min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
              <div className="grid min-w-0 content-start gap-3">
                {assessments.map((assessment) => {
                  const active = assessment.id === selectedId;
                  return (
                    <button
                      key={assessment.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedId(assessment.id)}
                      className={cx(
                        'grid min-w-0 gap-2 rounded-tile border p-3 text-left focus-ring',
                        active
                          ? 'border-role-teacher bg-role-teacher-soft'
                          : 'border-border-subtle bg-surface-elevated',
                      )}
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <Chip>
                          {assessment.subject}｜{assessment.unitName}
                        </Chip>
                        <StatusPill tone="neutral">
                          {assessment.isPublished ? '已發布' : '未發布'}
                        </StatusPill>
                      </div>
                      <p className="break-words text-title font-bold text-text-primary">
                        {assessment.title}
                      </p>
                      <p className="text-meta tabular-nums text-text-secondary">
                        共 {assessment.questions.length} 題
                      </p>
                    </button>
                  );
                })}
              </div>
              <Card className="grid min-w-0 content-start gap-3">
                {selected ? (
                  <>
                    <div className="min-w-0">
                      <h3 className="break-words text-h2 font-bold text-text-primary">
                        {selected.title}
                      </h3>
                      <p className="text-meta text-text-secondary">
                        {selected.subject}｜{selected.unitName}
                      </p>
                    </div>
                    <ConceptHotspotList
                      stats={stats}
                      loading={statsLoading}
                      error={statsError}
                      onRetry={() => setStatsReload((value) => value + 1)}
                    />
                  </>
                ) : (
                  <p className="text-body text-text-secondary">請選擇一份自我評測查看匿名概念熱點。</p>
                )}
              </Card>
            </div>
          )}

          {courseId ? (
            <SelfAssessmentEditorModal
              open={editorOpen}
              onClose={() => setEditorOpen(false)}
              courseId={courseId}
              onCreated={(created) => {
                setAssessments((current) => [created, ...(current ?? [])]);
                setSelectedId(created.id);
                setStats(null);
                setStatsReload((value) => value + 1);
              }}
            />
          ) : null}
        </>
      )}
    </section>
  );
}
