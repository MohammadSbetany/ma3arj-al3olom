"use client";
import Link from "./link";
import { BookOpen, Check, Circle, CircleCheck, ExternalLink, FileText, Play } from "lucide-react";
import type { GroupView, ItemView } from "@/lib/catalog";
import type { useProgress } from "@/lib/client/progress-store";
import { canOpen, hostName, itemHref } from "@/lib/hrefs";
import { count, digits, fmt, m, num } from "@/lib/i18n";
import { groupProgress, isExtra, itemProgress, lessonProgress, lessonsInRange, type Progress } from "@/lib/progress/rules";

type Rec = ReturnType<typeof useProgress>["record"];
/**
 * One step per group, in the book's order. An optional step carries a flag instead of a number, unless the whole stage
 * is optional: then its steps are numbered as in the book.
 */
export function GroupSteps({ groups, progress, record }: { groups: GroupView[]; progress: Progress; record: Rec }) {
  const extra = (g: GroupView) => g.items.every(isExtra);
  const flag = !groups.every(extra);
  const numbered = groups.filter((g) => !(flag && extra(g)));
  return (
    <ol className="mt-5">
      {groups.map((g, n) => {
        const v = groupProgress(g, progress);
        const done = v !== null && v >= 1;
        const at = numbered.indexOf(g) + 1;
        const options = [...new Set(g.items.map((i) => i.option))];
        return (
          <li key={g.id} className="grid grid-cols-[2rem_1fr] gap-x-3 sm:grid-cols-[2.5rem_1fr] sm:gap-x-5">
            <div className="flex flex-col items-center">
              <span className={`mt-3 flex size-8 items-center justify-center rounded-md text-sm font-semibold ${done ? "bg-green-wash text-green" : at ? "bg-sunken text-soft" : ""}`}>
                {done ? <><Check className="size-4" aria-hidden="true" /><span className="sr-only">{num(at)}</span></> : at ? num(at) : <span className="size-2 rounded-full bg-line" />}
              </span>
              {n < groups.length - 1 && <span className="mt-2 w-px flex-1 bg-line" />}
            </div>
            <div className="min-w-0 pb-5 pt-2">
              {g.title && <h3 className="pt-1.5 text-base">{g.title}</h3>}
              {g.note && <p className="pt-1.5 font-medium text-green">{g.note}</p>}
              {g.rule === "choose" && options.length > 1 ? (
                <Choice g={g} options={options} progress={progress} record={record} flag={flag} />
              ) : (
                <ul className="divide-y divide-line">{g.items.map((i) => <ItemRow key={i.id} i={i} progress={progress} record={record} flag={flag} />)}</ul>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Choice({ g, options, progress, record, flag }: { g: GroupView; options: number[]; progress: Progress; record: Rec; flag: boolean }) {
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
              <ul className="divide-y divide-line">{g.items.filter((i) => i.option === o).map((i) => <ItemRow key={i.id} i={i} progress={progress} record={record} flag={flag} />)}</ul>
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

/** Few lessons get a button each: the learner sees every part without opening the first. */
const PARTS = 3;

function ItemRow({ i, progress, record, flag }: { i: ItemView; progress: Progress; record: Rec; flag: boolean }) {
  const Icon = ICON[i.kind];
  const v = itemProgress(i, progress);
  const done = v >= 1;
  const quiet = flag && isExtra(i);
  // a book or article is opened and marked on its own page; a title without a link is marked here
  const video = i.kind === "video" || i.kind === "video_series";
  const byHand = !canOpen(i) || (video && (i.role === "memorize" || i.access === "link"));
  const parts = i.access === "video" ? lessonsInRange(i) : [];
  const seen = parts.filter((l) => lessonProgress(l, progress) >= 1).length;
  const meta = [m.kind[i.kind], i.person, i.access === "video" && i.lessonCount > 1 ? count(i.lessonCount, "lesson") : null, i.note].filter(Boolean);
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1 py-3">
      <Icon className={`mt-1.5 size-5 shrink-0 ${done ? "text-green" : "text-soft"}`} aria-hidden="true" />
      <div className="min-w-0 flex-1 basis-52">
        {canOpen(i)
          ? <Link href={itemHref(i, progress)} className={`hover:text-blue hover:underline hover:underline-offset-4 ${quiet ? "" : "font-medium"}`}><bdi>{i.title}</bdi></Link>
          : <bdi className={quiet ? "" : "font-medium"}>{i.title}</bdi>}
        {i.role !== "core" && (flag || !isExtra(i)) && <span className={`tag ms-2 ${i.role === "optional" ? "bg-saffron-wash text-saffron-ink" : "bg-sunken text-soft"}`}>{m.role[i.role]}</span>}
        <p className="text-sm text-soft">{meta.join("، ")}</p>
        {i.linkNote && <p className="text-sm text-soft">{i.linkNote}</p>}
        {!canOpen(i) && <p className="text-sm text-soft">{m.item.noLink}</p>}
        {parts.length > 1 && parts.length <= PARTS && (
          <ul className="mt-1.5 flex flex-wrap gap-2">
            {parts.map((l, n) => <li key={l.id}><Link href={`/learn/lesson/${l.id}`} className="btn-line text-sm">{digits(fmt(m.item.part, { n: n + 1 }))}<span className="sr-only">: {i.title}</span></Link></li>)}
          </ul>
        )}
        {v > 0 && !done && i.access === "video" && i.lessonCount > 1 && (
          <p className="text-sm text-saffron-ink">{fmt(m.lesson.lessonOf, { n: Math.min(seen + 1, i.lessonCount), m: i.lessonCount })}</p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1 max-sm:w-full max-sm:ps-8">
        {video && i.access === "link" && i.links.length === 1 && (
          <a href={i.links[0].url} target="_blank" rel="noopener" className="btn-quiet">
            <ExternalLink className="size-4" /><bdi dir="ltr">{hostName(i.links[0].host)}</bdi><span className="sr-only">{m.item.external}</span>
          </a>
        )}
        {byHand && (
          <button type="button" aria-pressed={done} onClick={() => record({ type: "item", id: i.id, done: !done })}
            className={`icon-btn ${done ? "text-green" : ""}`} title={done ? m.item.unmark : m.item.markDone}>
            {done ? <CircleCheck className="size-6" /> : <Circle className="size-6" />}
            <span className="sr-only">{done ? m.item.unmark : m.item.markDone}: {i.title}</span>
          </button>
        )}
      </div>
    </li>
  );
}
