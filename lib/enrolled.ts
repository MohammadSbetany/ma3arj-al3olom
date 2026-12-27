import "server-only";
import { getStages } from "./catalog";
import { asVisitor } from "./db";
import { scienceProgress, stageProgress } from "./progress/rules";
import { loadProgress } from "./user-progress";

export type ScienceProgress = { steps: (number | null)[]; total: number | null };

/** How far the learner has come in each science they opened, by science id. */
export async function enrolledProgress(user: string): Promise<Map<number, ScienceProgress>> {
  const [progress, opened] = await Promise.all([
    loadProgress(user), asVisitor(user, (q) => q<{ id: number }>("select science_id id from enrollments where user_id = $1", [user])),
  ]);
  const stages = await Promise.all(opened.map(async ({ id }) => [id, await getStages(id)] as const));
  return new Map(stages.map(([id, s]) => [id, { steps: s.map((t) => stageProgress(t, progress)), total: scienceProgress(s, progress) }]));
}
