import Link from "next/link";
import { asService } from "@/lib/db";
import { m } from "@/lib/i18n";
import { resolveReport } from "../actions";

export default async function Reports() {
  const rows = await asService((q) => q<{ id: number; kind: "broken_video" | "text_error" | "wrong_answer" | "rights" | "other"; body: string; day: string; lesson_id: number | null; slug: string | null; title: string | null }>(
    `select x.id, x.kind, x.body, to_char(x.created_at, 'YYYY-MM-DD') as day, x.lesson_id, r.slug, coalesce(l.title, r.title) title
     from reports x left join lessons l on l.id = x.lesson_id left join resources r on r.id = x.resource_id where x.resolved_at is null order by x.id desc limit 200`));
  if (!rows.length) return <p>{m.admin.none}</p>;
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-start gap-3 py-3">
          <div className="min-w-0 flex-1">
            <p><strong>{m.report[r.kind]}</strong> <span className="text-sm text-soft">{r.day}</span></p>
            {r.title && <Link className="text-blue hover:underline" href={r.lesson_id ? `/learn/lesson/${r.lesson_id}` : `/learn/book/${r.slug}`}>{r.title}</Link>}
            <p className="whitespace-pre-wrap">{r.body}</p>
          </div>
          <form action={resolveReport}><input type="hidden" name="id" value={r.id} /><button className="btn-line">{m.admin.resolve}</button></form>
        </li>
      ))}
    </ul>
  );
}
