import { useEffect, useState } from 'react';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { Course } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';

export function SchoolCoursesPage() {
  const toast = useToast();
  const [courses, setCourses] = useState<Course[]>([]);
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
              <p className="mt-3 rounded-xl bg-surface-panel px-3 py-3 font-mono text-lg">
                班級代碼：{course.enrollCode}
              </p>
            </GlassPanel>
          ))}
        </div>
      </div>
    </RoleShell>
  );
}
