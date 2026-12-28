import "server-only";
import { isAdmin } from "./auth";
import { asService } from "./db";

export type Report = {
  id: number; kind: "broken_video" | "text_error" | "rights" | "other"; body: string | null; created_at: string | Date;
  lesson_id: number | null; lesson: string | null; slug: string | null; title: string | null; total: number;
};

/** What learners reported and the owner has not closed yet, newest first. Anybody but the owner gets null. */
export async function openReports(): Promise<Report[] | null> {
  if (!(await isAdmin())) return null;
  return asService((q) => q<Report>(
    `select r.id, r.kind, r.body, r.created_at, l.id lesson_id, l.title lesson, b.slug, b.title, count(*) over ()::int total
     from reports r left join lessons l on l.id = r.lesson_id left join resources b on b.id = coalesce(r.resource_id, l.resource_id)
     where r.resolved_at is null order by r.created_at desc, r.id desc limit 50`));
}
