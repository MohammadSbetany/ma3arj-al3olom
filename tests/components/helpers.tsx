import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import type { BookPage, GroupView, ItemView, LessonPage, ScienceView, StageView } from "@/lib/catalog";
import { router } from "../request";

/** Every request the page makes, and what the test's server says. */
export const calls: { url: string; body: unknown }[] = [];
export let answer: (url: string, body: unknown) => Response | Promise<Response> = () => Response.json({});
export const serve = (f: typeof answer) => void (answer = f);

export function withPage() {
  beforeEach(() => {
    localStorage.clear();
    calls.length = 0;
    router.calls.length = 0;
    router.pathname = "/";
    answer = () => Response.json({});
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url: String(url), body });
      return answer(String(url), body);
    });
  });
  afterEach(cleanup);
}
export const saved = () => calls.filter((c) => c.url === "/api/progress").flatMap((c) => (c.body as { entries: { type: string }[] }).entries);

export const item = (o: Partial<ItemView> = {}): ItemView => ({
  id: 1, option: 1, role: "core", kind: "book", resourceId: 11, rangeFrom: null, rangeTo: null, pages: null, lessons: [], slug: "kitab", title: "كتاب تجريبي",
  person: "مؤلف تجريبي", note: null, linkNote: null, links: [], access: "link", lessonCount: 0, ...o,
});
export const series = (o: Partial<ItemView> = {}) => item({
  id: 2, kind: "video_series", access: "video", title: "سلسلة تجريبية", slug: "silsila", lessonCount: 2,
  lessons: [{ id: 21, durationS: 100, available: true }, { id: 22, durationS: 100, available: true }], ...o,
});
export const group = (items: ItemView[], o: Partial<GroupView> = {}): GroupView => ({ id: 5, rule: "all", chooseN: null, title: null, note: null, items, ...o });
export const stage = (number: number, groups: GroupView[], o: Partial<StageView> = {}): StageView => ({
  id: number, number, title: `المرحلة ${number}`, goal: null, authorNote: null, page: null, pending: 0, prerequisites: [], groups, ...o,
});
export const science = (stages: StageView[], o: Partial<ScienceView> = {}): ScienceView => ({
  id: 7, slug: "ilm", title: "علم تجريبي", summary: null, authorNote: null, mode: "topic", field: { slug: "majal", title: "مجال تجريبي" }, stages, ...o,
});
const context = { scienceId: 7, scienceSlug: "ilm", scienceTitle: "علم تجريبي", stage: 1, stageTitle: "المرحلة 1", topicId: 3, topicTitle: "مجال تجريبي", mode: "topic" as const };
export const book = (o: Partial<BookPage> = {}): BookPage => ({
  id: 11, slug: "kitab", title: "كتاب تجريبي", person: "مؤلف تجريبي", kind: "book", edition: null, publisher: null, linkNote: null, pages: null, archiveId: null,
  access: "link", links: [{ label: null, host: "archive.org", url: "https://archive.org/download/a/1.pdf" }], context, itemId: 1, sections: [], ...o,
});
const row = (id: number, o = {}) => ({ id, number: id - 20, youtubeId: `yt${id}`, title: `درس ${id}`, durationS: 100 as number | null, available: true, embeddable: true, ...o });
export const lesson = (o: Partial<LessonPage> = {}): LessonPage => ({
  lesson: row(22), resource: { id: 12, slug: "silsila", title: "سلسلة تجريبية", kind: "video_series", person: "ملق تجريبي", linkNote: null },
  lessons: [row(21), row(22), row(23, { available: false, durationS: null }), row(24, { durationS: null })], context, ...o,
});
export { row };
