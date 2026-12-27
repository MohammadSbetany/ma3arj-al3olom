import { total, union, within, type Range } from "./ranges";

/* ---------- watching ---------- */

export const SAMPLE_S = 5;
const COMPLETE_LESSON = 0.9;
const COMPLETE_BOOK = 0.95;
export const PAGE_READ_MS = 10_000;

/**
 * Adds the stretch between two samples only if it was really played: time must have moved forward by no more than
 * the clock allows at this speed. A jump ahead or back adds nothing.
 */
export function watchedStretch(prev: number, now: number, elapsedS: number, rate: number): Range | null {
  const moved = now - prev;
  if (moved <= 0 || moved > elapsedS * Math.max(rate, 0.25) + 1.5) return null;
  return [Math.floor(prev), Math.ceil(now)];
}

export const lessonDone = (watched: Range[], durationS: number | null | undefined) =>
  Boolean(durationS && durationS > 0 && total(watched) >= COMPLETE_LESSON * durationS);

/* ---------- roadmap ---------- */

export type Role = "core" | "parallel" | "memorize" | "optional" | "reference";
export type Kind = "video_series" | "video" | "book" | "article";

export type LessonInfo = { id: number; durationS: number | null; available: boolean };

export type Item = {
  id: number;
  option: number;
  role: Role;
  kind: Kind;
  resourceId: number;
  rangeFrom: number | null;
  rangeTo: number | null;
  /** null when the text is not in the app: then it is completed by hand */
  pages: number | null;
  lessons: LessonInfo[];
};
export type Group = { id: number; rule: "all" | "choose"; chooseN: number | null; items: Item[] };
export type Stage = { id: number; number: number; groups: Group[] };

export type LessonState = { watched: Range[]; position: number; done: boolean; at: number };
export type BookState = { last: number; read: Range[]; at: number };
export type Progress = {
  lessons: Record<number, LessonState>;
  books: Record<number, BookState>;
  items: Record<number, boolean>;
  choices: Record<number, number[]>;
};
export const emptyProgress = (): Progress => ({ lessons: {}, books: {}, items: {}, choices: {} });

/** Optional works and works to consult when needed: shown and flagged, never required. */
export const isExtra = (i: { role: Role }) => i.role === "optional" || i.role === "reference";
const countable = (i: Item) => !isExtra(i);
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function lessonProgress(l: LessonInfo, p: Progress): number {
  const s = p.lessons[l.id];
  if (!s) return 0;
  if (s.done) return 1;
  return l.durationS ? Math.min(1, total(s.watched) / l.durationS) : 0;
}

export function lessonsInRange(i: Item): LessonInfo[] {
  return i.lessons
    .slice((i.rangeFrom ?? 1) - 1, i.rangeTo ?? undefined)
    .filter((l) => l.available);
}

export function itemProgress(i: Item, p: Progress): number {
  if (p.items[i.id]) return 1;
  if (i.role === "memorize") return 0;
  if (i.lessons.length) {
    const ls = lessonsInRange(i);
    if (!ls.length) return 0;
    // weight by duration; lessons whose duration is unknown weigh as much as the average one
    const known = ls.filter((l) => l.durationS).map((l) => l.durationS as number);
    const mean = known.length ? avg(known) : 1;
    const w = ls.map((l) => l.durationS ?? mean);
    return ls.reduce((s, l, n) => s + w[n] * lessonProgress(l, p), 0) / w.reduce((a, b) => a + b, 0);
  }
  if (i.pages) {
    const from = i.rangeFrom ?? 1;
    const to = (i.rangeTo ?? i.pages) + 1;
    const share = within(p.books[i.resourceId]?.read ?? [], from, to) / (to - from);
    return share >= COMPLETE_BOOK ? 1 : share;
  }
  return 0;
}

const options = (g: Group) => {
  const by = new Map<number, Item[]>();
  for (const i of g.items) if (countable(i)) by.set(i.option, [...(by.get(i.option) ?? []), i]);
  return by;
};

/** null = nothing required here, so it stays out of every average */
export function groupProgress(g: Group, p: Progress): number | null {
  const by = options(g);
  if (!by.size) return null;
  const val = new Map([...by].map(([o, items]) => [o, avg(items.map((i) => itemProgress(i, p)))]));
  if (g.rule === "all") return avg([...val.values()]);
  const n = Math.min(g.chooseN ?? 1, val.size);
  const chosen = (p.choices[g.id] ?? []).filter((o) => val.has(o));
  if (chosen.length) return avg(chosen.map((o) => val.get(o)!));
  return avg([...val.values()].sort((a, b) => b - a).slice(0, n));
}

export function stageProgress(s: Stage, p: Progress): number | null {
  const v = s.groups.map((g) => groupProgress(g, p)).filter((x): x is number => x !== null);
  return v.length ? avg(v) : null;
}

export function scienceProgress(stages: Stage[], p: Progress): number | null {
  const v = stages.map((s) => stageProgress(s, p)).filter((x): x is number => x !== null);
  return v.length ? avg(v) : null;
}

/** First unfinished required item in stage order, respecting the learner's chosen options. `can` leaves out items that cannot be opened. */
export function nextItem(stages: Stage[], p: Progress, can: (i: Item) => boolean = () => true): { stage: Stage; group: Group; item: Item } | null {
  for (const stage of stages) {
    for (const group of stage.groups) {
      const by = options(group);
      let open = [...by.keys()];
      if (group.rule === "choose") {
        const n = Math.min(group.chooseN ?? 1, by.size);
        const chosen = (p.choices[group.id] ?? []).filter((o) => by.has(o));
        const value = (o: number) => avg(by.get(o)!.map((i) => itemProgress(i, p)));
        const started = open.filter((o) => value(o) > 0).sort((a, b) => value(b) - value(a));
        open = chosen.length ? chosen : [...started, ...open.filter((o) => !started.includes(o))].slice(0, n);
      }
      for (const o of open) for (const item of by.get(o)!) if (itemProgress(item, p) < 1 && can(item)) return { stage, group, item };
    }
  }
  return null;
}

/** First unfinished available lesson, or the first one when all are finished. */
export function nextLesson(i: Item, p: Progress): LessonInfo | null {
  const ls = lessonsInRange(i);
  return ls.find((l) => lessonProgress(l, p) < 1) ?? ls[0] ?? null;
}

/* ---------- merging two copies (two devices, or a guest who signs up) ---------- */

export function merge(a: Progress, b: Progress): Progress {
  const out = emptyProgress();
  const keys = (x: object, y: object) => [...new Set([...Object.keys(x), ...Object.keys(y)])].map(Number);
  for (const k of keys(a.lessons, b.lessons)) {
    const [x, y] = [a.lessons[k], b.lessons[k]];
    if (!x || !y) out.lessons[k] = x ?? y;
    else {
      const late = y.at >= x.at ? y : x;
      out.lessons[k] = { watched: union(x.watched, y.watched), position: late.position, done: x.done || y.done, at: late.at };
    }
  }
  for (const k of keys(a.books, b.books)) {
    const [x, y] = [a.books[k], b.books[k]];
    if (!x || !y) out.books[k] = x ?? y;
    else {
      const late = y.at >= x.at ? y : x;
      out.books[k] = { read: union(x.read, y.read), last: late.last, at: late.at };
    }
  }
  for (const k of keys(a.items, b.items)) if (a.items[k] || b.items[k]) out.items[k] = true;
  for (const k of keys(a.choices, b.choices)) out.choices[k] = b.choices[k] ?? a.choices[k];
  return out;
}
