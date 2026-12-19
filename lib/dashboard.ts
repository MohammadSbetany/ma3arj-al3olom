import "server-only";
import { loadStages, type StageView } from "./catalog";
import { asVisitor } from "./db";
import { scienceProgress, stageProgress, type Progress } from "./progress/rules";
import { loadProgress } from "./user-progress";

export type Enrolled = { id: number; slug: string; title: string; goal: number | null; stages: StageView[] };

export async function enrolledSciences(user: string): Promise<{ sciences: Enrolled[]; progress: Progress }> {
  const progress = await loadProgress(user);
  const sciences = await asVisitor(user, async (q) => {
    const rows = await q<Omit<Enrolled, "stages">>(
      `select s.id, s.slug, s.title, e.weekly_minutes goal from enrollments e join sciences s on s.id = e.science_id
       where e.user_id = $1 order by e.last_opened_at desc`, [user]);
    const out: Enrolled[] = [];
    for (const r of rows) out.push({ ...r, stages: await loadStages(q, r.id) });
    return out;
  });
  return { sciences, progress };
}

export async function enrolledProgress(user: string) {
  const { sciences, progress } = await enrolledSciences(user);
  return new Map(sciences.map((s) => [s.id, {
    steps: s.stages.map((t) => stageProgress(t, progress)),
    total: scienceProgress(s.stages, progress),
  }]));
}
