import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { asVisitor } from "@/lib/db";

/** Stable address for a series: opens its first unfinished lesson. */
export default async function SeriesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await getUser();
  const [l] = await asVisitor(user?.id ?? null, (q) => q<{ id: number }>(
    `select l.id from lessons l join resources r on r.id = l.resource_id
     ${user ? "left join lesson_progress p on p.lesson_id = l.id and p.user_id = $2" : ""}
     where r.slug = $1 and l.available and l.number >= 0
     order by ${user ? "p.completed_at is not null," : ""} l.number limit 1`, user ? [slug, user.id] : [slug]));
  // a series that only has outside links (sound files, a page) is shown like a book; an unknown one is not found there
  if (!l) redirect(`/learn/book/${slug}`);
  redirect(`/learn/lesson/${l.id}`);
}
