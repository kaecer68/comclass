import { useEffect, useState } from 'react';
import { Button, useToast } from '@comclass/ui';
import type { Course } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';
import { Card, PageTitleCard } from '../../components/ui/Card.js';

export function StudentCoursesPage() {
  const toast = useToast();
  const [enrollCode, setEnrollCode] = useState('');
  const [courses, setCourses] = useState<Course[]>([]);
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

  async function enroll(event: React.FormEvent) {
    event.preventDefault();
    const token = getToken();
    if (!token) return;
    setBusy(true);
    try {
      await apiClient.enrollCourseByCode(enrollCode, token);
      toast.show({ title: '已加入班級', variant: 'success' });
      setEnrollCode('');
      await load();
    } catch (error) {
      toast.show({ title: '加入班級失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <RoleShell>
      <div className="grid gap-4">
        <PageTitleCard
          role="student"
          badge="學生專屬空間"
          title="我的班級"
          description="學生工作台"
        />
        <Card>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => void enroll(event)}>
            <label className="grid gap-1 text-sm font-semibold">
              班級加入碼
              <input
                className="min-h-12 min-w-48 rounded-xl border border-border-subtle bg-surface-canvas px-4 text-2xl tracking-[0.3em]"
                value={enrollCode}
                onChange={(event) => setEnrollCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
                required
              />
            </label>
            <Button type="submit" disabled={busy || enrollCode.length !== 6}>加入班級</Button>
          </form>
        </Card>
        <div className="grid gap-3 md:grid-cols-2">
          {courses.map((course) => (
            <Card key={course.id}>
              <h2 className="text-xl font-bold">{course.name}</h2>
              <p className="mt-1 text-sm text-text-secondary">{course.subject} · {course.gradeBand} · {course.academicTerm}</p>
            </Card>
          ))}
        </div>
      </div>
    </RoleShell>
  );
}
