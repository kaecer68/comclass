import { useEffect, useState } from 'react';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { Course, CourseDetail } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';

const COURSE_ROLE_LABELS: Record<string, string> = {
  teacher: '主教師',
  co_teacher: '協同教師',
  student: '學生',
};

export function SchoolCoursesPage() {
  const toast = useToast();
  const [courses, setCourses] = useState<Course[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CourseDetail | null>(null);
  const [lookupEmail, setLookupEmail] = useState('');
  const [lookupRole, setLookupRole] = useState<'teacher' | 'co_teacher' | 'student'>('student');
  const [memberBusyId, setMemberBusyId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('自然');
  const [gradeBand, setGradeBand] = useState('國中');
  const [academicTerm, setAcademicTerm] = useState('115上');
  const [busy, setBusy] = useState(false);

  async function load() {
    const token = getToken();
    if (!token) return;
    try {
      setCourses(await apiClient.listCourses(token));
    } catch (error) {
      toast.show({ title: '載入班級失敗', description: getErrorMessage(error), variant: 'error' });
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    const token = getToken();
    if (!token) return;
    setBusy(true);
    try {
      await apiClient.createCourse({ name, subject, gradeBand, academicTerm }, token);
      toast.show({ title: '班級已建立', variant: 'success' });
      setName('');
      await load();
    } catch (error) {
      toast.show({ title: '建立班級失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function toggleRoster(course: Course) {
    if (openId === course.id) {
      setOpenId(null);
      setDetail(null);
      return;
    }
    const token = getToken();
    if (!token) return;
    setMemberBusyId(course.id);
    try {
      setDetail(await apiClient.getCourse(course.id, token));
      setOpenId(course.id);
    } catch (error) {
      toast.show({ title: '載入名冊失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setMemberBusyId(null);
    }
  }

  async function addMember() {
    const token = getToken();
    if (!token || !detail || !lookupEmail.trim()) return;
    setMemberBusyId('lookup');
    try {
      const found = await apiClient.lookupCourseMember(detail.id, lookupEmail.trim(), token);
      await apiClient.addCourseMember(detail.id, { userId: found.id, courseRole: lookupRole }, token);
      toast.show({ title: '已加入名冊', variant: 'success' });
      setLookupEmail('');
      setDetail(await apiClient.getCourse(detail.id, token));
    } catch (error) {
      toast.show({ title: '加入名冊失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setMemberBusyId(null);
    }
  }

  async function removeMember(userId: string, displayName: string) {
    const token = getToken();
    if (!token || !detail) return;
    setMemberBusyId(userId);
    try {
      await apiClient.removeCourseMember(detail.id, userId, token);
      toast.show({ title: `已移除 ${displayName}`, variant: 'success' });
      setDetail(await apiClient.getCourse(detail.id, token));
    } catch (error) {
      toast.show({ title: '移除失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setMemberBusyId(null);
    }
  }

  return (
    <RoleShell>
      <div className="grid gap-4">
        <GlassPanel className="rounded-3xl p-6">
          <p className="text-sm font-bold text-accent-primary">學校工作台</p>
          <h1 className="mt-1 text-3xl font-bold">班級與名冊</h1>
        </GlassPanel>
        <GlassPanel className="rounded-2xl p-5">
          <h2 className="text-xl font-bold">建立班級</h2>
          <form className="mt-3 grid gap-3 md:grid-cols-4" onSubmit={(event) => void create(event)}>
            <label className="grid gap-1 text-sm font-semibold">
              班級名稱
              <input
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
              />
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              科目
              <input
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              學段
              <select
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={gradeBand}
                onChange={(event) => setGradeBand(event.target.value)}
              >
                <option>國小</option>
                <option>國中</option>
                <option>高中</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              學期
              <input
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={academicTerm}
                onChange={(event) => setAcademicTerm(event.target.value)}
              />
            </label>
            <Button type="submit" disabled={busy} className="md:col-span-4">
              {busy ? '建立中…' : '建立班級'}
            </Button>
          </form>
        </GlassPanel>
        <div className="grid gap-3 md:grid-cols-2">
          {courses.map((course) => (
            <GlassPanel key={course.id} className="rounded-2xl p-5">
              <h2 className="text-xl font-bold">{course.name}</h2>
              <p className="mt-1 text-sm text-text-secondary">
                {course.subject} · {course.gradeBand} · {course.academicTerm} · {course.memberCount} 位成員
              </p>
              {course.enrollCode ? (
                <p className="mt-3 rounded-xl bg-surface-panel px-3 py-3 font-mono text-lg">
                  班級加入碼：{course.enrollCode}
                </p>
              ) : null}
              <Button
                className="mt-3"
                variant="secondary"
                disabled={memberBusyId === course.id}
                onClick={() => void toggleRoster(course)}
              >
                {openId === course.id ? '收合名冊' : '管理名冊'}
              </Button>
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
                          disabled={memberBusyId === member.userId}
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
                    <Button disabled={memberBusyId === 'lookup' || !lookupEmail.trim()} onClick={() => void addMember()}>
                      加入
                    </Button>
                  </div>
                </div>
              ) : null}
            </GlassPanel>
          ))}
        </div>
      </div>
    </RoleShell>
  );
}
