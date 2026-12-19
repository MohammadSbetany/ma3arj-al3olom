"use client";
import Link from "next/link";
import { BookOpen, Check, ChevronDown, Circle, CircleCheck, ExternalLink, FileText, Play } from "lucide-react";
import type { GroupView, ItemView } from "@/lib/catalog";
import type { useProgress } from "@/lib/client/progress-store";
import { hostName, itemHref } from "@/lib/hrefs";
import { count, fmt, m, num } from "@/lib/i18n";
import { groupProgress, itemProgress, lessonProgress, lessonsInRange, type Progress } from "@/lib/progress/rules";

type Rec = ReturnType<typeof useProgress>["record"];
const isExtra = (i: ItemView) => i.role === "optional" || i.role === "reference";

export function GroupSteps({ groups, progress, record }: { groups: GroupView[]; progress: Progress; record: Rec }) {
  return (
    <ol className="mt-5">
      {groups.map((g, n) => {
        const main = g.items.filter((i) => !isExtra(i));
        const extra = g.items.filter(isExtra);
        const v = groupProgress(g, progress);
        const done = v !== null && v >= 1;
        const options = [...new Set(main.map((i) => i.option))];
        const choose = g.rule === "choose" && options.length > 1;
        return (
          <li key={g.id} className="grid grid-cols-[2rem_1fr] gap-x-3 sm:grid-cols-[2.5rem_1fr] sm:gap-x-5">
            <div className="flex flex-col items-center" aria-hidden="true">
              <span className={`mt-3 flex size-8 items-center justify-center rounded-md text-sm font-semibold ${done ? "bg-green-wash text-green" : "bg-sunken text-soft"}`}>
                {done ? <Check className="size-4" /> : num(n + 1)}
              </span>
              {n < groups.length - 1 && <span className="mt-2 w-px flex-1 bg-line" />}
            </div>
            <div className="min-w-0 pb-5 pt-2">
              {g.title && <h3 className="pt-1.5 text-base">{g.title}</h3>}
              {choose ? (
                <Choice g={g} options={options} main={main} progress={progress} record={record} />
              ) : main.length > 0 && (
                <ul className="divide-y divide-line">{main.map((i) => <ItemRow key={i.id} i={i} progress={progress} record={record} />)}</ul>
              )}
              {extra.length > 0 && (
                <details className="group mt-1" open={!main.length}>
                  <summary className="btn-quiet"><ChevronDown className="size-4 transition-transform group-open:rotate-180" />{m.science.extra} ({num(extra.length)})</summary>
                  <ul className="divide-y divide-line border-s-2 border-line ps-4">{extra.map((i) => <ItemRow key={i.id} i={i} progress={progress} record={record} quiet />)}</ul>
                </details>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Choice({ g, options, main, progress, record }: { g: GroupView; options: number[]; main: ItemView[]; progress: Progress; record: Rec }) {
  const n = Math.min(g.chooseN ?? 1, options.length);
  const chosen = progress.choices[g.id] ?? [];
  const pick = (o: number) => {
    const next = chosen.includes(o) ? chosen.filter((x) => x !== o) : n === 1 ? [o] : [...chosen, o].slice(-n);
    record({ type: "choice", id: g.id, options: next });
  };
  return (
    <fieldset>
      <legend className="pt-1.5 text-[0.95rem] font-medium text-saffron-ink">{fmt(m.science.choose, { n, m: options.length })}</legend>
      <div className="mt-2 grid gap-2">
        {options.map((o) => {
          const on = chosen.includes(o);
          return (
            <div key={o} className={`rounded-lg border px-3 sm:px-4 ${on ? "border-blue bg-blue-wash" : "border-line bg-surface"}`}>
              <ul className="divide-y divide-line">{main.filter((i) => i.option === o).map((i) => <ItemRow key={i.id} i={i} progress={progress} record={record} />)}</ul>
              <button type="button" aria-pressed={on} onClick={() => pick(o)} className="btn-quiet -mt-1 mb-1">
                {on ? <CircleCheck className="size-5" /> : <Circle className="size-5 text-soft" />}{on ? m.science.picked : m.science.pick}
              </button>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

const ICON = { video_series: Play, video: Play, book: BookOpen, article: FileText };

export function ItemRow({ i, progress, record, quiet = false }: { i: ItemView; progress: Progress; record: Rec; quiet?: boolean }) {
  const Icon = ICON[i.kind];
  const v = itemProgress(i, progress);
  const done = v >= 1;
  const byHand = i.role === "memorize" || i.access === "link" || i.access === "embed";
  const seen = i.access === "video" ? lessonsInRange(i).filter((l) => lessonProgress(l, progress) >= 1).length : 0;
  const meta = [m.kind[i.kind], i.person, i.access === "video" && i.lessonCount > 1 ? count(i.lessonCount, "lesson") : null, i.note].filter(Boolean);
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1 py-3">
      <Icon className={`mt-1.5 size-5 shrink-0 ${done ? "text-green" : "text-soft"}`} aria-hidden="true" />
      <div className="min-w-0 flex-1 basis-52">
        <Link href={itemHref(i, progress)} className={`hover:text-blue hover:underline hover:underline-offset-4 ${quiet ? "" : "font-medium"}`}><bdi>{i.title}</bdi></Link>
        {i.role !== "core" && i.role !== "optional" && <span className="tag ms-2 bg-sunken text-soft">{m.role[i.role]}</span>}
        <p className="text-sm text-soft">{meta.join("، ")}</p>
        {i.linkNote && <p className="text-sm text-soft">{i.linkNote}</p>}
        {v > 0 && !done && i.access === "video" && i.lessonCount > 1 && (
          <p className="text-sm text-saffron-ink">{fmt(m.lesson.lessonOf, { n: Math.min(seen + 1, i.lessonCount), m: i.lessonCount })}</p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1 max-sm:w-full max-sm:ps-8">
        {i.access === "link" && i.links.length === 1 && (
          <a href={i.links[0].url} target="_blank" rel="noopener" className="btn-quiet">
            <ExternalLink className="size-4" /><bdi dir="ltr">{hostName(i.links[0].host)}</bdi><span className="sr-only">{m.item.external}</span>
          </a>
        )}
        {i.access === "link" && i.links.length > 1 && <Link href={`/learn/book/${i.slug}`} className="btn-quiet">{count(i.links.length, "volume")}</Link>}
        {byHand && (
          <button type="button" aria-pressed={done} onClick={() => record({ type: "item", id: i.id, done: !done })}
            className={`icon-btn ${done ? "text-green" : ""}`} title={done ? m.item.unmark : i.role === "memorize" ? m.item.markDone : m.item.markRead}>
            {done ? <CircleCheck className="size-6" /> : <Circle className="size-6" />}
            <span className="sr-only">{done ? m.item.unmark : m.item.markRead}: {i.title}</span>
          </button>
        )}
      </div>
    </li>
  );
}
