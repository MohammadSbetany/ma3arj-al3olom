import { describe, expect, it } from "vitest";
import { format, normalise, parse, total, union } from "@/lib/progress/ranges";
import * as R from "@/lib/progress/rules";

const item = (o: Partial<R.Item> = {}): R.Item => ({
  id: 1, option: 1, role: "core", kind: "book", resourceId: 1, rangeFrom: null, rangeTo: null, pages: null, lessons: [], ...o,
});
const lesson = (id: number, durationS: number | null = 100, available = true) => ({ id, durationS, available });
const seen = (to: number, done = false): R.LessonState => ({ watched: [[0, to]], position: to, done, at: 1 });
const P = (o: Partial<R.Progress>): R.Progress => ({ ...R.emptyProgress(), ...o });
const group = (items: R.Item[], o: Partial<R.Group> = {}): R.Group => ({ id: 9, rule: "all", chooseN: null, items, ...o });
const stage = (groups: R.Group[], number = 1): R.Stage => ({ id: number, number, groups });

describe("ranges", () => {
  it("sorts, merges and drops empty ranges", () => {
    expect(normalise([[5, 9], [0, 5], [20, 20], [8, 12]])).toEqual([[0, 12]]);
    expect(total(union([[0, 5]], [[10, 15]]))).toBe(10);
  });
  it("round-trips the database text", () => {
    expect(parse("{[0,5),[7,9)}")).toEqual([[0, 5], [7, 9]]);
    expect(format([[7, 9], [0, 5]])).toBe("{[0,5),[7,9)}");
    expect(parse("{}")).toEqual([]);
  });
});

describe("watching", () => {
  it("counts continuous play and honours speed", () => {
    expect(R.watchedStretch(10, 15, 5, 1)).toEqual([10, 15]);
    expect(R.watchedStretch(10, 20, 5, 2)).toEqual([10, 20]);
  });
  it("does not count skipping ahead or back", () => {
    expect(R.watchedStretch(10, 900, 5, 1)).toBeNull();
    expect(R.watchedStretch(900, 10, 5, 1)).toBeNull();
  });
  it("skipping to the end does not complete a lesson", () => {
    expect(R.lessonDone([[0, 10], [990, 1000]], 1000)).toBe(false);
    expect(R.lessonDone([[0, 900]], 1000)).toBe(true);
    expect(R.lessonDone([[0, 900]], null)).toBe(false);
  });
});

describe("items", () => {
  it("weighs a series by duration and leaves unavailable videos out", () => {
    const i = item({ kind: "video_series", lessons: [lesson(1, 300), lesson(2, 100), lesson(3, 500, false)] });
    expect(R.itemProgress(i, P({ lessons: { 1: seen(300, true) } }))).toBeCloseTo(0.75);
  });
  it("uses an average weight when a duration is unknown", () => {
    const i = item({ kind: "video_series", lessons: [lesson(1, null), lesson(2, null)] });
    expect(R.itemProgress(i, P({ lessons: { 1: seen(50, true), 2: seen(50) } }))).toBe(0.5);
  });
  it("respects a lesson range", () => {
    const i = item({ kind: "video_series", rangeFrom: 2, rangeTo: 2, lessons: [lesson(1), lesson(2)] });
    expect(R.itemProgress(i, P({ lessons: { 2: seen(100, true) } }))).toBe(1);
  });
  it("a book is complete at 95% of its range", () => {
    const i = item({ pages: 100 });
    expect(R.itemProgress(i, P({ books: { 1: { last: 1, read: [[1, 95]], at: 1 } } }))).toBeCloseTo(0.94);
    expect(R.itemProgress(i, P({ books: { 1: { last: 1, read: [[1, 96]], at: 1 } } }))).toBe(1);
  });
  it("memorising and link-only items are completed by hand", () => {
    expect(R.itemProgress(item({ role: "memorize", pages: 10 }), P({ books: { 1: { last: 1, read: [[1, 11]], at: 1 } } }))).toBe(0);
    expect(R.itemProgress(item({ role: "memorize" }), P({ items: { 1: true } }))).toBe(1);
    expect(R.itemProgress(item(), P({}))).toBe(0);
  });
});

describe("groups, stages, sciences", () => {
  const a = item({ id: 1, option: 1 });
  const b = item({ id: 2, option: 2 });
  it("averages every option under 'all' and ignores optional items", () => {
    const g = group([a, b, item({ id: 3, option: 3, role: "optional" })]);
    expect(R.groupProgress(g, P({ items: { 1: true } }))).toBe(0.5);
  });
  it("'choose' takes the best option until the learner picks one", () => {
    const g = group([a, b], { rule: "choose", chooseN: 1 });
    expect(R.groupProgress(g, P({ items: { 2: true } }))).toBe(1);
    expect(R.groupProgress(g, P({ items: { 2: true }, choices: { 9: [1] } }))).toBe(0);
  });
  it("a bundle inside an option counts as one option", () => {
    const g = group([a, item({ id: 3, option: 1, role: "parallel" }), b], { rule: "choose", chooseN: 1 });
    expect(R.groupProgress(g, P({ items: { 1: true }, choices: { 9: [1] } }))).toBe(0.5);
  });
  it("a stage with nothing required has no percentage and stays out of the average", () => {
    const extra = stage([group([item({ role: "optional" })])], 2);
    expect(R.stageProgress(extra, P({}))).toBeNull();
    expect(R.scienceProgress([stage([group([a])]), extra], P({ items: { 1: true } }))).toBe(1);
    expect(R.scienceProgress([], P({}))).toBeNull();
  });
  it("survives a choice whose option is hidden", () => {
    const g = group([a], { rule: "choose", chooseN: 2 });
    expect(R.groupProgress(g, P({ items: { 1: true }, choices: { 9: [7] } }))).toBe(1);
  });
});

describe("next step", () => {
  const s = [
    stage([group([item({ id: 1 })])], 1),
    stage([group([item({ id: 2, option: 1 }), item({ id: 3, option: 2 })], { id: 5, rule: "choose", chooseN: 1 })], 2),
  ];
  it("follows stage order and the chosen option", () => {
    expect(R.nextItem(s, P({}))?.item.id).toBe(1);
    expect(R.nextItem(s, P({ items: { 1: true } }))?.item.id).toBe(2);
    expect(R.nextItem(s, P({ items: { 1: true }, choices: { 5: [2] } }))?.item.id).toBe(3);
    expect(R.nextItem(s, P({ items: { 1: true, 3: true } }))).toBeNull();
  });
  it("opens the first unfinished lesson", () => {
    const i = item({ lessons: [lesson(1), lesson(2)] });
    expect(R.nextLesson(i, P({ lessons: { 1: seen(100, true) } }))?.id).toBe(2);
  });
});

describe("merging two devices or a guest", () => {
  it("unions ranges and keeps the latest position", () => {
    const m = R.merge(
      P({ lessons: { 1: { watched: [[0, 50]], position: 50, done: false, at: 10 } }, items: { 4: true } }),
      P({ lessons: { 1: { watched: [[40, 90]], position: 20, done: true, at: 5 } }, choices: { 2: [1] } }),
    );
    expect(m.lessons[1]).toEqual({ watched: [[0, 90]], position: 50, done: true, at: 10 });
    expect(m.items).toEqual({ 4: true });
    expect(m.choices).toEqual({ 2: [1] });
  });
});
