import "server-only";
import { asVisitor } from "./db";

export type Note = {
  id: number; lessonId: number | null; at: number | null; resourceId: number | null; page: number | null; quote: string | null; body: string;
  bookmark: boolean; createdAt: string; title: string | null; slug: string | null; pageLabel: string | null;
};

export function listNotes(user: string, f: { lessonId?: number | null; resourceId?: number | null; limit?: number } = {}): Promise<Note[]> {
  return asVisitor(user, (q) => q<Note>(
    `select n.id, n.lesson_id "lessonId", n.at_s "at", n.resource_id "resourceId", n.page_seq page, n.quote, n.body, n.is_bookmark bookmark,
       to_char(n.created_at, 'YYYY-MM-DD') "createdAt", coalesce(l.title, r.title) title, r.slug, null::text "pageLabel"
     from notes n left join lessons l on l.id = n.lesson_id left join resources r on r.id = n.resource_id
     where ($1::bigint is null or n.lesson_id = $1) and ($2::bigint is null or n.resource_id = $2)
     order by case when $1::bigint is null then null else n.at_s end nulls last, n.created_at desc limit $3`,
    [f.lessonId ?? null, f.resourceId ?? null, f.limit ?? 500]));
}
