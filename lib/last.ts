import "server-only";
import { asVisitor } from "./db";

/** The learner's most recent lesson or page. */
export async function lastPlace(user: string) {
  const [r] = await asVisitor(user, (q) => q<{ href: string; title: string; sub: string }>(
    `select href, title, sub from (
       select '/learn/lesson/' || l.id href, l.title, r.title sub, lp.updated_at from lesson_progress lp
         join lessons l on l.id = lp.lesson_id join resources r on r.id = l.resource_id
       union all
       select '/learn/book/' || r.slug, r.title, '', bp.updated_at from book_progress bp join resources r on r.id = bp.resource_id
     ) x order by updated_at desc limit 1`));
  return r ?? null;
}
