import "server-only";
import { loadStages, type StageView } from "./catalog";
import { asVisitor } from "./db";
import { scienceProgress, stageProgress } from "./progress/rules";
import { loadProgress } from "./user-progress";

export type ScienceProgress = { steps: (number | null)[]; total: number | null };

/** How far the learner has come in each science they opened, by science id. */
export async function enrolledProgress(user: string): Promise<Map<number, ScienceProgress>> {
  const progress = await loadProgress(user);
  const stages = await asVisitor(user, async (q) => {
    const out: [number, StageView[]][] = [];
    for (const { id } of await q<{ id: number }>("select science_id id from enrollments where user_id = $1", [user])) out.push([id, await loadStages(q, id)]);
    return out;
  });
  return new Map(stages.map(([id, s]) => [id, { steps: s.map((t) => stageProgress(t, progress)), total: scienceProgress(s, progress) }]));
}
