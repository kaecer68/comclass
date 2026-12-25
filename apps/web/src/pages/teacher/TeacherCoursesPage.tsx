import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, useToast } from '@comclass/ui';
import type { Course, CourseDetail } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';
import { Card, PageTitleCard } from '../../components/ui/Card.js';
import { Chip } from '../../components/ui/Chip.js';
import { ModuleGate, useModuleFlags } from '../../components/ui/ModuleGate.js';
import { MODULE_FLAG_LABELS, enabledModuleFlags } from '../../lib/module-flags.js';
import { CourseModuleFlagsPanel } from '../../components/module-flags/CourseModuleFlagsPanel.js';
import { TeacherSelfAssessmentPanel } from '../../components/learning-blocks/TeacherSelfAssessmentPanel.js';

const COURSE_ROLE_LABELS: Record<string, string> = {
  teacher: '主教師',
  co_teacher: '協同教師',
  student: '學生',
};

export function TeacherCoursesPage() {
  const moduleFlags = useModuleFlags();
  const navigate = useNavigate();
  const toast = useToast();
  const [courses, setCourses] = useState<Course[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CourseDetail | null>(null);
  const [lookupEmail, setLookupEmail] = useState('');
  const [lookupRole, setLookupRole] = useState<'teacher' | 'co_teacher' | 'student'>('student');
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let active = true;
    void apiClient
      .listCourses(token)
      .then((rows) => {
        if (active) setCourses(rows);
      })
      .catch((cause) => {
        if (active) setError(getErrorMessage(cause));
      });
    return () => {
      active = false;
    };
  }, []);

  async function toggleRoster(course: Course) {
    if (openId === course.id) {
      setOpenId(null);
      setDetail(null);
      return;
    }
    const token = getToken();
    if (!token) return;
    setBusyId(course.id);
    try {
      setDetail(await apiClient.getCourse(course.id, token));
      setOpenId(course.id);
    } catch (cause) {
      toast.show({ title: '載入名冊失敗', description: getErrorMessage(cause), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  async function addMember() {
    const token = getToken();
    if (!token || !detail || !lookupEmail.trim()) return;
    setBusyId('lookup');
    try {
      const found = await apiClient.lookupCourseMember(detail.id, lookupEmail.trim(), token);
      await apiClient.addCourseMember(detail.id, { userId: found.id, courseRole: lookupRole }, token);
      toast.show({ title: '已加入名冊', variant: 'success' });
      setLookupEmail('');
      setDetail(await apiClient.getCourse(detail.id, token));
    } catch (cause) {
      toast.show({ title: '加入名冊失敗', description: getErrorMessage(cause), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  async function removeMember(userId: string, displayName: string) {
    const token = getToken();
    if (!token || !detail) return;
    setBusyId(userId);
    try {
      await apiClient.removeCourseMember(detail.id, userId, token);
      toast.show({ title: `已移除 ${displayName}`, variant: 'success' });
      setDetail(await apiClient.getCourse(detail.id, token));
    } catch (cause) {
      toast.show({ title: '移除失敗', description: getErrorMessage(cause), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <RoleShell>
      <div className="grid gap-4">
        <PageTitleCard
          role="teacher"
          badge="教師專屬空間"
          title={courses[0] ? `班級管理：${courses[0].name}` : '班級管理'}
          description="教師工作台"
          action={
            <Button onClick={() => navigate('/teacher/sessions')}>開啟一般教室</Button>
          }
        />
        {error ? (
          <p role="alert" className="text-body text-accent-danger">
            {error}
          </p>
        ) : null}
        <div className="grid gap-3 md:grid-cols-2">
          {courses.map((course) => (
            <Card key={course.id}>
              <h2 className="text-xl font-bold">{course.name}</h2>
              <p className="mt-1 text-sm text-text-secondary">
                {course.subject} · {course.gradeBand} · {course.academicTerm} · {course.memberCount} 位成員
              </p>
              {course.enrollCode ? (
                <p className="mt-3 rounded-xl bg-surface-panel px-3 py-3 font-mono text-lg">
                  班級加入碼：{course.enrollCode}
                </p>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  disabled={busyId === course.id}
                  onClick={() => void toggleRoster(course)}
                >
                  {openId === course.id ? '收合名冊' : '管理名冊'}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => navigate(`/teacher/sessions?courseId=${course.id}`)}
                >
                  查看班級課堂
                </Button>
              </div>
              {openId === course.id && detail ? (
                <div className="mt-4 grid gap-3 border-t border-border-subtle pt-4">
                  <div className="grid gap-2">
                    {detail.members.map((member) => (
                      <div key={member.userId} className="flex items-center justify-between gap-2 rounded-xl bg-surface-panel px-3 py-2">
                        <div>
                          <p className="font-semibold">{member.displayName}</p>
                          <p className="text-sm text-text-secondary">
                            {COURSE_ROLE_LABELS[member.courseRole] ?? member.courseRole}
                            {member.email ? ` · ${member.email}` : ''}
                          </p>
                        </div>
                        <Button
                          variant="ghost"
                          disabled={busyId === member.userId}
                          onClick={() => void removeMember(member.userId, member.displayName)}
                        >
                          移除
                        </Button>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="grid flex-1 gap-1 text-sm font-semibold">
                      以電子郵件加入成員
                      <input
                        type="email"
                        className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                        value={lookupEmail}
                        onChange={(event) => setLookupEmail(event.target.value)}
                        placeholder="name@school.edu"
                      />
                    </label>
                    <label className="grid gap-1 text-sm font-semibold">
                      身分
                      <select
                        className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                        value={lookupRole}
                        onChange={(event) =>
                          setLookupRole(event.target.value as 'teacher' | 'co_teacher' | 'student')
                        }
                      >
                        <option value="student">學生</option>
                        <option value="co_teacher">協同教師</option>
                        <option value="teacher">主教師</option>
                      </select>
                    </label>
                    <Button disabled={busyId === 'lookup' || !lookupEmail.trim()} onClick={() => void addMember()}>
                      加入
                    </Button>
                  </div>
                </div>
              ) : null}
            </Card>
          ))}
        </div>
        <Card>
          <h2 className="text-h2 font-bold text-text-primary">已啟用的學習模組</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {enabledModuleFlags(moduleFlags).map((key) => (
              <Chip key={key}>{MODULE_FLAG_LABELS[key]}</Chip>
            ))}
          </div>
        </Card>
        <CourseModuleFlagsPanel courses={courses} />
        <ModuleGate flag="selfAssessmentErrorlog">
          <TeacherSelfAssessmentPanel courses={courses} />
        </ModuleGate>
      </div>
    </RoleShell>
  );
}
