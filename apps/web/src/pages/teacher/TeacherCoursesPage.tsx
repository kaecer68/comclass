import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, GlassPanel } from '@comclass/ui';
import type { Course } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';

export function TeacherCoursesPage() {
  const navigate = useNavigate();
  const [courses, setCourses] = useState<Course[]>([]);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <RoleShell>
      <div className="grid gap-4">
        <GlassPanel className="rounded-3xl p-6">
          <p className="text-sm font-bold text-accent-primary">教師工作台</p>
          <h1 className="mt-1 text-3xl font-bold">我的班級</h1>
          {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
        </GlassPanel>
        <div className="grid gap-3 md:grid-cols-2">
          {courses.map((course) => (
            <GlassPanel key={course.id} className="rounded-2xl p-5">
              <h2 className="text-xl font-bold">{course.name}</h2>
              <p className="mt-1 text-sm text-text-secondary">
                {course.subject} · {course.gradeBand} · {course.academicTerm} · {course.memberCount} 位成員
              </p>
              <p className="mt-3 rounded-xl bg-surface-panel px-3 py-3 font-mono text-lg">
                加入代碼：{course.enrollCode}
              </p>
              <Button className="mt-3" variant="secondary" onClick={() => navigate('/teacher/sessions')}>
                查看班級課堂
              </Button>
            </GlassPanel>
          ))}
        </div>
      </div>
    </RoleShell>
  );
}
