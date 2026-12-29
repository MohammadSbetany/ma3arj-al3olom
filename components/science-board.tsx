"use client";
import Link from "./link";
import { ArrowLeft, Check, Info } from "lucide-react";
import type { ScienceView, StageView } from "@/lib/catalog";
import { useProgress } from "@/lib/client/progress-store";
import { canOpen, itemHref } from "@/lib/hrefs";
import { count, fmt, m, num } from "@/lib/i18n";
import { nextItem, scienceProgress, stageProgress, type Progress } from "@/lib/progress/rules";
import type { ItemView } from "@/lib/catalog";
import { AuthorIntro } from "./author-text";
import { GroupSteps } from "./group-steps";

const isMain = (s: StageView, all: StageView[]) => s.title.startsWith("المرحلة") || !all.some((x) => x.title.startsWith("المرحلة"));
const pct = (v: number | null) => (v === null ? null : Math.floor(v * 100));

export function ScienceBoard({ science, signedIn, initial, selected }: { science: ScienceView; signedIn: boolean; initial: Progress; selected: number | null }) {
  const { progress, record } = useProgress(signedIn, initial);
  const all = science.stages;
  const next = nextItem(all, progress);
  const open = nextItem(all, progress, (i) => canOpen(i as ItemView));
  const total = scienceProgress(all, progress);
  const visible = all.some((s) => s.groups.length > 0);
  const shown = all.find((s) => s.number === selected) ?? all.find((s) => s.number === next?.stage.number) ?? all[0];
  const main = all.filter((s) => isMain(s, all));
  const extra = all.filter((s) => !isMain(s, all));
  const started = (total ?? 0) > 0;
  return (
    <div className="wrap py-6 md:py-10">
      <header className="flex flex-wrap items-end gap-x-8 gap-y-4">
        <div className="min-w-0 flex-1 basis-72">
          {science.field && <Link href={`/#${science.field.slug}`} className="-my-1.5 inline-flex min-h-11 items-center text-sm text-soft hover:text-blue">{science.field.title}</Link>}
          <h1 className="text-2xl font-bold sm:text-3xl">{science.title}</h1>
          <p className="mt-1 text-soft">{count(main.length, "stage")}{started && total !== null ? `، ${fmt(m.home.percent, { n: pct(total)! })}` : ""}</p>
          {science.summary && <p className="mt-3 max-w-[65ch]">{science.summary}</p>}
        </div>
        {visible && <div>
        {open ? (
          <Link href={itemHref(open.item as ItemView, progress)} className="btn-main px-6 text-base" onClick={() => record({ type: "enroll", id: science.id })}>
            {started ? m.science.continue : m.science.start}<ArrowLeft className="size-5" />
          </Link>
        ) : !next && total !== null && <p className="flex items-center gap-2 rounded-md bg-green-wash px-4 py-2 font-medium text-green"><Check className="size-5" />{m.science.done}</p>}
        </div>}
      </header>
      {science.field?.authorNote && <AuthorIntro title={science.field.title} text={science.field.authorNote} />}
      {science.authorNote && <AuthorIntro title={science.title} text={science.authorNote} />}

      {!visible ? (
        <p className="mt-10 rounded-lg bg-saffron-wash p-5 text-saffron-ink"><strong className="block">{m.home.soon}</strong>{m.home.soonNote}</p>
      ) : (
        <>
          {all.length > 1 && (
            <nav aria-label={m.science.path} className="mt-8">
              <ol className="grid gap-1.5 md:grid-flow-col md:auto-cols-fr md:items-end">
                {main.map((s, i) => (
                  <Step key={s.id} s={s} slug={science.slug} value={stageProgress(s, progress)} active={s.id === shown.id}
                    current={s.number === next?.stage.number && started} rise={i / Math.max(1, main.length - 1)} />
                ))}
              </ol>
              {extra.length > 0 && (
                <div className="my-4 flex flex-wrap items-center gap-2">
                  <span className="text-sm text-soft">{m.science.more}</span>
                  {extra.map((s) => (
                    <Link key={s.id} href={`?stage=${s.number}`} replace scroll={false} aria-current={s.id === shown.id ? "true" : undefined}
                      className="inline-flex min-h-11 items-center rounded-md border border-line bg-surface px-3 text-[0.95rem] hover:border-blue aria-[current]:border-blue aria-[current]:bg-blue-wash aria-[current]:font-medium">
                      {s.title.replace(/^التوسع: /, "")}
                    </Link>
                  ))}
                </div>
              )}
            </nav>
          )}
          <StageBody key={shown.id} s={shown} progress={progress} record={record} single={all.length === 1} />
        </>
      )}
    </div>
  );
}

function Step({ s, slug, value, active, current, rise }: { s: StageView; slug: string; value: number | null; active: boolean; current: boolean; rise: number }) {
  const done = value !== null && value >= 1;
  const edge = done ? "border-green" : current ? "border-saffron" : active ? "border-blue" : "border-line";
  return (
    <li>
      <Link href={`/science/${slug}?stage=${s.number}`} replace scroll={false} aria-current={active ? "step" : undefined}
        style={{ "--rise": `${4.75 + rise * 6}rem` } as React.CSSProperties}
        className={`flex items-center gap-3 rounded-md border-s-4 ${edge} px-4 py-3 md:block md:min-h-(--rise) md:rounded-b-none md:border-s-0 md:border-t-4 ${active ? "bg-blue-wash" : "bg-surface hover:bg-sunken"}`}>
        <span className={`block min-w-0 flex-1 ${active ? "font-semibold" : "font-medium"}`}>{s.title}</span>
        <span className="block shrink-0 text-sm text-soft">
          {done ? <span className="inline-flex items-center gap-1 text-green"><Check className="size-4" />{m.item.done}</span>
            : !s.groups.length ? m.home.soon
            : value ? `${num(pct(value)!)}٪` : count(s.groups.reduce((n, g) => n + g.items.length, 0), "ref")}
        </span>
      </Link>
    </li>
  );
}

function StageBody({ s, progress, record, single }: { s: StageView; progress: Progress; record: ReturnType<typeof useProgress>["record"]; single: boolean }) {
  const required = stageProgress(s, progress) !== null;
  const lookup = s.groups[0]?.items[0]?.role === "reference";
  return (
    <section aria-labelledby="stage" className={single ? "mt-6" : "border-t-4 border-blue pt-6"}>
      <h2 id="stage" className={single ? "sr-only" : "text-xl"}>{s.title}</h2>
      {s.goal && <p className="mt-1 max-w-[65ch] text-soft">{s.goal}</p>}
      {s.prerequisites.map((p) => (
        <p key={`${p.slug}${p.number}`} className="mt-3 flex max-w-[70ch] gap-2.5 rounded-md bg-saffron-wash px-4 py-3">
          <Info className="mt-1 size-5 shrink-0 text-saffron-ink" />
          <span>{p.kind === "required" ? m.science.required : m.science.recommended}: <Link href={`/science/${p.slug}?stage=${p.number}`} className="font-medium text-blue underline underline-offset-4">{p.science}، {p.stage}</Link>. <span className="text-soft">{p.note}.</span></span>
        </p>
      ))}
      {s.authorNote && <AuthorIntro text={s.authorNote} />}
      {s.groups.length > 0 && !required && <p className="mt-3 text-soft">{lookup ? m.science.lookupOnly : m.science.extraOnly}</p>}
      {s.groups.length ? <GroupSteps groups={s.groups} progress={progress} record={record} /> : <p className="mt-4 text-soft">{m.science.allHidden}</p>}
      {s.pending > 0 && <p className="mt-6 text-sm text-soft">{fmt(m.science.pending, { n: s.pending })}</p>}
    </section>
  );
}
