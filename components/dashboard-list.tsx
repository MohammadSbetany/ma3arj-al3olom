import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { setGoal } from "@/app/actions";
import type { ItemView } from "@/lib/catalog";
import type { Enrolled } from "@/lib/dashboard";
import { itemHref } from "@/lib/hrefs";
import { fmt, m } from "@/lib/i18n";
import type { Note } from "@/lib/notes";
import { nextItem, scienceProgress, stageProgress, type Progress } from "@/lib/progress/rules";
import { NoteList } from "./note-list";
import { Stairs } from "./stairs";

export function DashboardList({ sciences, progress, notes, week }: { sciences: Enrolled[]; progress: Progress; notes: Note[]; week: Record<number, number> }) {
  return (
    <div className="wrap max-w-4xl py-8">
      <h1 className="text-2xl font-bold">{m.dashboard.title}</h1>
      {!sciences.length && <p className="mt-4">{m.dashboard.empty} <Link href="/" className="text-blue underline underline-offset-4">{m.dashboard.choose}</Link></p>}
      <ul className="mt-4 divide-y divide-line">
        {sciences.map((s) => {
          const total = scienceProgress(s.stages, progress);
          const next = nextItem(s.stages, progress);
          const item = next?.item as ItemView | undefined;
          return (
            <li key={s.id} className="grid gap-x-8 gap-y-3 py-6 md:grid-cols-[1fr_16rem]">
              <div className="min-w-0">
                <div className="flex items-center gap-3">
                  <Stairs steps={s.stages.slice(0, 8).map((t) => stageProgress(t, progress))} className="h-8 shrink-0" />
                  <h2 className="text-lg"><Link href={`/science/${s.slug}`} className="hover:text-blue">{s.title}</Link></h2>
                  <span className="text-soft">{fmt(m.home.percent, { n: Math.floor((total ?? 0) * 100) })}</span>
                </div>
                {item ? (
                  <Link href={itemHref(item, progress)} className="group mt-3 flex items-center gap-3 rounded-md bg-saffron-wash px-4 py-3">
                    <span className="min-w-0 flex-1"><span className="block text-sm text-saffron-ink">{m.dashboard.next}: {next!.stage.number ? s.stages.find((x) => x.id === next!.stage.id)?.title : ""}</span><bdi className="font-medium group-hover:underline">{item.title}</bdi></span>
                    <ArrowLeft className="size-5 shrink-0 text-saffron-ink" />
                  </Link>
                ) : <p className="mt-3 text-green">{m.dashboard.allDone}</p>}
              </div>
              <form action={setGoal} className="text-sm text-soft">
                <p className="text-base text-ink">{m.dashboard.week}: {fmt(m.dashboard.minutes, { n: week[s.id] ?? 0 })}{s.goal ? ` ${fmt(m.dashboard.ofGoal, { n: s.goal })}` : ""}</p>
                <input type="hidden" name="science" value={s.id} />
                <label className="mt-1 block">{m.dashboard.goal}
                  <span className="mt-1 flex gap-1"><input name="minutes" type="number" min={0} max={5000} defaultValue={s.goal ?? ""} className="field w-24 text-base" /><button className="btn-quiet" aria-label={m.dashboard.goalSave}>{m.notes.save}</button></span>
                </label>
              </form>
            </li>
          );
        })}
      </ul>
      {notes.length > 0 && <section className="mt-6"><h2 className="text-lg">{m.dashboard.recentNotes}</h2><NoteList notes={notes} /><Link href="/notes" className="btn-quiet -ms-2">{m.nav.notes}</Link></section>}
    </div>
  );
}
