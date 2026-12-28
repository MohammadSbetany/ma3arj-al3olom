import { Check, Flag } from "lucide-react";
import { closeReport } from "@/app/actions";
import { fmt, m } from "@/lib/i18n";
import type { Report } from "@/lib/reports";
import Link from "./link";

const day = new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeZone: "Asia/Hebron" });

/** The owner's bar of learners' reports; nothing at all for anybody else. */
export function ReportsBar({ reports }: { reports: Report[] | null }) {
  if (!reports) return null;
  if (!reports.length) return (
    <div className="border-b border-line text-sm text-soft"><p className="wrap flex min-h-11 items-center gap-2"><Flag className="size-4" />{m.reports.none}</p></div>
  );
  return (
    <details className="border-b border-line bg-saffron-wash">
      <summary className="wrap flex min-h-11 cursor-pointer items-center gap-2 font-medium text-saffron-ink">
        <Flag className="size-4" />{fmt(m.reports.title, { n: reports[0].total })}
        <span className="ms-auto text-sm">{m.reports.show}</span>
      </summary>
      <ul aria-label={m.reports.list} className="wrap max-h-[60dvh] overflow-y-auto pb-3">
        {reports.map((r) => (
          <li key={r.id} className="flex items-start gap-3 border-t border-line py-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-soft">{m.report[r.kind]}، {day.format(new Date(r.created_at))}</p>
              {r.slug && (
                <Link href={r.lesson_id ? `/learn/lesson/${r.lesson_id}` : `/learn/book/${r.slug}`} className="font-medium text-blue hover:underline">
                  {r.lesson ? `${r.title}: ${r.lesson}` : r.title}
                </Link>
              )}
              {r.body && <p className="whitespace-pre-wrap break-words">{r.body}</p>}
            </div>
            <form action={closeReport}>
              <input type="hidden" name="id" value={r.id} />
              <button className="btn-line"><Check className="size-4" />{m.reports.done}</button>
            </form>
          </li>
        ))}
      </ul>
    </details>
  );
}
