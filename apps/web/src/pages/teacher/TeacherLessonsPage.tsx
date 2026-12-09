import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { Lesson } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';

export function TeacherLessonsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load() {
    const token = getToken();
    if (!token) return;
    try {
      setLessons(await apiClient.listLessons(token));
    } catch (error) {
      toast.show({ title: '載入教案失敗', description: getErrorMessage(error), variant: 'error' });
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function duplicate(id: string) {
    const token = getToken();
    if (!token) return;
    setBusyId(id);
    try {
      await apiClient.duplicateLesson(id, token);
      toast.show({ title: '已建立教案副本', variant: 'success' });
      await load();
    } catch (error) {
      toast.show({ title: '複製失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <RoleShell>
      <div className="grid gap-4">
        <GlassPanel className="rounded-3xl p-6">
          <p className="text-sm font-bold text-accent-primary">教師工作台</p>
          <h1 className="mt-1 text-3xl font-bold">教案庫</h1>
          <Button className="mt-4" onClick={() => navigate('/teacher/lessons/new')}>建立新教案</Button>
        </GlassPanel>
        <div className="grid gap-3">
          {lessons.map((lesson) => (
            <GlassPanel key={lesson.id} className="rounded-2xl p-5">
              <h2 className="text-xl font-bold">{lesson.title}</h2>
              <p className="mt-1 text-sm text-text-secondary">{lesson.subject} · {lesson.gradeBand} · 版本 {lesson.version}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => navigate(`/teacher/lessons/${lesson.id}/edit`)}>編輯</Button>
                <Button variant="ghost" disabled={busyId === lesson.id} onClick={() => void duplicate(lesson.id)}>複製</Button>
                <Button onClick={() => navigate(`/teacher/lessons/${lesson.id}/edit?launch=1`)}>開課</Button>
              </div>
            </GlassPanel>
          ))}
        </div>
      </div>
    </RoleShell>
  );
}
