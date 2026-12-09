import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { Lesson } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';

const LICENSE_LABELS: Record<string, string> = {
  cc_by: 'CC BY',
  cc_by_sa: 'CC BY-SA',
  cc_by_nc_sa: 'CC BY-NC-SA',
  all_rights_reserved: '保留所有權利',
};

interface CurriculumHit {
  id: string;
  code: string;
  subject: string;
  stage: string;
  domain: string | null;
  text: string;
  score: number;
}

interface PublicLesson {
  id: string;
  title: string;
  subject: string;
  gradeBand: string;
  contentLicense: 'cc_by' | 'cc_by_sa' | 'cc_by_nc_sa' | 'all_rights_reserved';
  forkedFromId: string | null;
  version: number;
  updatedAt: string;
}

export function TeacherLessonsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [curriculumQuery, setCurriculumQuery] = useState('');
  const [curriculumHits, setCurriculumHits] = useState<CurriculumHit[]>([]);
  const [publicLessons, setPublicLessons] = useState<PublicLesson[]>([]);
  const [publicQuery, setPublicQuery] = useState('');
  const [publicBusy, setPublicBusy] = useState(false);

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
    const token = getToken();
    if (!token) return;
    void apiClient
      .listPublicLessons({ limit: 6 }, token)
      .then(setPublicLessons)
      .catch(() => undefined);
  }, []);

  async function searchCurriculum() {
    const token = getToken();
    const q = curriculumQuery.trim();
    if (!token || !q) return;
    try {
      const result = await apiClient.searchCurriculum({ q, limit: 5 }, token);
      setCurriculumHits(result.results);
      if (result.results.length === 0) {
        toast.show({ title: '沒有符合的課綱條目', variant: 'error' });
      }
    } catch (error) {
      toast.show({ title: '課綱檢索失敗', description: getErrorMessage(error), variant: 'error' });
    }
  }

  async function searchPublicLessons() {
    const token = getToken();
    if (!token) return;
    setPublicBusy(true);
    try {
      setPublicLessons(
        await apiClient.listPublicLessons(
          { q: publicQuery.trim() || undefined, limit: 12 },
          token,
        ),
      );
    } catch (error) {
      toast.show({ title: '載入公開教案失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setPublicBusy(false);
    }
  }

  async function fork(id: string) {
    const token = getToken();
    if (!token) return;
    setBusyId(id);
    try {
      const forked = await apiClient.forkLesson(id, {}, token);
      toast.show({ title: '已建立衍生教案', variant: 'success' });
      navigate(`/teacher/lessons/${forked.id}/edit`);
    } catch (error) {
      toast.show({ title: '衍生失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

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
          <Button className="mt-4 min-h-12" onClick={() => navigate('/teacher/lessons/new')}>
            建立新教案
          </Button>
        </GlassPanel>

        <GlassPanel className="rounded-2xl p-5">
          <h2 className="text-xl font-bold">108 課綱檢索</h2>
          <p className="mt-1 text-sm text-text-secondary">
            輸入主題關鍵字，取得課綱條目建議（可貼入教案的課綱代碼）。
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              className="min-h-12 min-w-64 flex-1 rounded-xl border border-border-subtle bg-surface-canvas px-3"
              placeholder="例如：水循環、一元一次方程式"
              value={curriculumQuery}
              onChange={(event) => setCurriculumQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void searchCurriculum();
              }}
            />
            <Button className="min-h-12" onClick={() => void searchCurriculum()}>
              檢索
            </Button>
          </div>
          <div className="mt-3 grid gap-2">
            {curriculumHits.map((hit) => (
              <div key={hit.id} className="rounded-xl bg-surface-panel px-3 py-2">
                <p className="text-sm font-bold">
                  {hit.code} · {hit.subject} · {hit.stage}
                </p>
                <p className="mt-1 text-sm text-text-secondary">{hit.text}</p>
              </div>
            ))}
          </div>
        </GlassPanel>

        <GlassPanel className="rounded-2xl p-5">
          <h2 className="text-xl font-bold">公開教案庫</h2>
          <p className="mt-1 text-sm text-text-secondary">
            依授權條款可衍生（Fork）的社群教案；衍生後為你機構的私有副本並保留溯源。
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              aria-label="公開教案關鍵詞"
              className="min-h-12 min-w-64 flex-1 rounded-xl border border-border-subtle bg-surface-canvas px-3"
              placeholder="以標題關鍵詞搜尋公開教案"
              value={publicQuery}
              onChange={(event) => setPublicQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void searchPublicLessons();
              }}
            />
            <Button variant="secondary" className="min-h-12" onClick={() => void searchPublicLessons()} disabled={publicBusy}>
              {publicBusy ? '搜尋中…' : '搜尋公開教案'}
            </Button>
          </div>
          <div className="mt-3 grid gap-2">
            {publicLessons.length === 0 ? (
              <p className="text-sm text-text-secondary">目前沒有公開教案。</p>
            ) : (
              publicLessons.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-panel px-3 py-2"
                >
                  <div>
                    <p className="font-semibold">{item.title}</p>
                    <p className="text-sm text-text-secondary">
                      {item.subject} · {item.gradeBand} · {LICENSE_LABELS[item.contentLicense] ?? item.contentLicense}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    className="min-h-12"
                    disabled={busyId === item.id || item.contentLicense === 'all_rights_reserved'}
                    onClick={() => void fork(item.id)}
                  >
                    衍生此教案
                  </Button>
                </div>
              ))
            )}
          </div>
        </GlassPanel>

        <div className="grid gap-3">
          {lessons.map((lesson) => (
            <GlassPanel key={lesson.id} className="rounded-2xl p-5">
              <h2 className="text-xl font-bold">{lesson.title}</h2>
              <p className="mt-1 text-sm text-text-secondary">
                {lesson.subject} · {lesson.gradeBand} · 版本 {lesson.version} ·{' '}
                {LICENSE_LABELS[lesson.contentLicense] ?? lesson.contentLicense}
                {lesson.forkedFromId ? ' · 衍生教案' : ''}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="secondary" className="min-h-12" onClick={() => navigate(`/teacher/lessons/${lesson.id}/edit`)}>
                  編輯
                </Button>
                <Button variant="ghost" className="min-h-12" disabled={busyId === lesson.id} onClick={() => void duplicate(lesson.id)}>
                  複製
                </Button>
                <Button className="min-h-12" onClick={() => navigate(`/teacher/lessons/${lesson.id}/edit?launch=1`)}>
                  開課
                </Button>
              </div>
            </GlassPanel>
          ))}
        </div>
      </div>
    </RoleShell>
  );
}
