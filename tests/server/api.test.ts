import { describe, expect, it, vi } from "vitest";
import { GET as pages } from "@/app/api/books/[slug]/pages/route";
import { GET as pdf } from "@/app/api/books/[slug]/pdf/route";
import { GET as searchBook } from "@/app/api/books/[slug]/search/route";
import { GET as transcript } from "@/app/api/lessons/[id]/transcript/route";
import { POST as progress } from "@/app/api/progress/route";
import { POST as report } from "@/app/api/reports/route";
import { asService } from "@/lib/db";
import { searchAll } from "@/lib/search";
import { union } from "@/lib/progress/ranges";
import { loadProgress } from "@/lib/user-progress";
import { BOOK, get, hostBook, LINKED, one, params, post, school, signIn, transcribedLesson, withDatabase } from "./helpers";

withDatabase();
const lesson = () => one<{ id: number }>("select l.id from lessons l join resources r on r.id = l.resource_id where r.status = 'published' and r.madhhab is null and l.duration_s is null and l.available order by l.id limit 1");

describe("saving progress", () => {
  const save = (...entries: object[]) => progress(post("/api/progress", { entries }));

  it("refuses another website, a visitor without an account, and a malformed body", async () => {
    expect((await progress(post("/api/progress", { entries: [] }, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await save({ type: "enroll", id: 1 })).status).toBe(401);
    await signIn("مدخل خاطئ");
    for (const body of ["not json", { entries: [] }, { entries: [{ type: "lesson", id: -1 }] }, { entries: [{ type: "other", id: 1 }] }])
      expect((await progress(post("/api/progress", body))).status).toBe(400);
  });
  it("stores every kind of entry", async () => {
    const user = await signIn("محفوظ");
    const { id } = await lesson();
    const item = await one<{ id: number; group_id: number; option_no: number; science: number }>(
      "select i.id, i.group_id, i.option_no, s.science_id science from items i join step_groups g on g.id = i.group_id join stages s on s.id = g.stage_id where g.rule = 'choose' order by i.id limit 1");
    const r = await save({ type: "lesson", id, position: 40, watched: [[0, 40]], done: false, at: Date.now() }, { type: "item", id: item.id, done: true },
      { type: "choice", id: item.group_id, options: [item.option_no, 99] }, { type: "enroll", id: item.science });
    expect(await r.json()).toEqual({ saved: 4 });
    const p = await loadProgress(user);
    expect(p.lessons[id]).toMatchObject({ position: 40, watched: [[0, 40]], done: false });
    expect(p.items).toEqual({ [item.id]: true });
    // an option that does not exist in the group is dropped
    expect(p.choices).toEqual({ [item.group_id]: [item.option_no] });
    expect(await one("select count(*)::int n from enrollments where user_id = $1", [user])).toEqual({ n: 1 });

    await save({ type: "item", id: item.id, done: false }, { type: "choice", id: item.group_id, options: [] });
    expect(await loadProgress(user)).toMatchObject({ items: {}, choices: {} });
  });
  it("replaces a choice with the new one: repeated, unknown and another group's options are dropped", async () => {
    const user = await signIn("مختار");
    const [a, b] = await asService((q) => q<{ id: number; options: number[] }>(
      `select g.id, array_agg(distinct i.option_no order by i.option_no) options from step_groups g join items i on i.group_id = g.id
       where g.rule = 'choose' group by g.id having count(distinct i.option_no) > 1 order by g.id limit 2`));
    const [one, two] = a.options;
    const none = Array.from({ length: 100 }, (_, i) => i + 1).filter((o) => !a.options.includes(o));
    const choose = async (id: number, options: number[]) => {
      expect(await (await save({ type: "choice", id, options })).json()).toEqual({ saved: 1 });
      return (await loadProgress(user)).choices;
    };
    expect(await choose(a.id, [two, one, two, none[0], two, one])).toEqual({ [a.id]: [one, two] });
    expect(await choose(a.id, [one])).toEqual({ [a.id]: [one] });
    expect(await choose(b.id, [b.options[1]])).toEqual({ [a.id]: [one], [b.id]: [b.options[1]] });
    // twenty at once, most of them unknown
    expect(await choose(a.id, [...none.slice(0, 19), two])).toEqual({ [a.id]: [two], [b.id]: [b.options[1]] });
    // a group that does not exist stores nothing
    expect(await choose(99_999_999, [1, 2])).not.toHaveProperty("99999999");
    // twenty options at most
    expect((await save({ type: "choice", id: a.id, options: Array.from({ length: 21 }, () => one) })).status).toBe(400);
    // another learner's choices are untouched
    await signIn("مختار آخر");
    await save({ type: "choice", id: a.id, options: [] });
    expect((await loadProgress(user)).choices[a.id]).toEqual([two]);
  });
  it("counts a choice by its options, so that one request cannot carry thousands of them", async () => {
    await signIn("كثير الاختيار");
    const full = { type: "choice", id: 99_999_999, options: Array.from({ length: 20 }, (_, i) => i + 1) };
    // 3000 entries as before, but 63,000 options and entries together
    expect((await save(...Array.from({ length: 3000 }, () => full))).status).toBe(429);
    await signIn("قليل الاختيار");
    expect((await save(...Array.from({ length: 300 }, () => full))).status).toBe(200);
    // 300 × 21 twice is over the minute's 12,000
    expect((await save(...Array.from({ length: 300 }, () => full))).status).toBe(429);
    expect((await save({ type: "enroll", id: 1 })).status).toBe(429);
  });
  it("marks a lesson, takes the mark back, and keeps it back", async () => {
    const user = await signIn("متراجع");
    const { id } = await lesson();
    await save({ type: "lesson", id, position: 90, watched: [[0, 100]], done: true, at: Date.now() });
    expect((await loadProgress(user)).lessons[id].done).toBe(true);
    expect(await (await save({ type: "undo", id, position: 0, watched: [[0, 30], [500, 600]], at: Date.now() })).json()).toEqual({ saved: 1 });
    // undoing never adds watched time that was not there
    expect((await loadProgress(user)).lessons[id]).toMatchObject({ done: false, position: 0, watched: [[0, 30]] });
    await save({ type: "lesson", id, position: 35, watched: [[30, 35]], done: false, at: Date.now() });
    expect((await loadProgress(user)).lessons[id]).toMatchObject({ done: false, watched: [[0, 35]] });
  });
  it("undoing touches only the learner's own row", async () => {
    const { id } = await lesson();
    const first = await signIn("صاحب العلامة");
    await save({ type: "lesson", id, position: 1, watched: [], done: true, at: Date.now() });
    await signIn("شخص آخر");
    expect(await (await save({ type: "undo", id, position: 0, watched: [], at: Date.now() })).json()).toEqual({ saved: 0 });
    expect((await loadProgress(first)).lessons[id].done).toBe(true);
  });
  it("ignores lessons and books the visitor cannot see, and a clock in the future", async () => {
    const user = await signIn("ساعة خاطئة");
    const hidden = await one<{ id: number }>("select l.id from lessons l join resources r on r.id = l.resource_id where r.madhhab = 'shafii' limit 1");
    await school(false);
    expect(await (await save({ type: "lesson", id: hidden.id, position: 1, watched: [], done: true, at: 1 }, { type: "book", id: 999_999, last: 1, read: [], at: 1 })).json()).toEqual({ saved: 0 });
    await school(true);
    const { id } = await lesson();
    await save({ type: "lesson", id, position: 1, watched: [], done: false, at: Date.now() + 1e9 });
    expect((await loadProgress(user)).lessons[id].at).toBeLessThanOrEqual(Date.now() + 1000);
  });
  it("refuses broken-up stretches by the thousand, and what it accepts stays small in the database", async () => {
    await signIn("مفتت");
    const lessons = await asService((q) => q<{ id: number }>("select l.id from lessons l join resources r on r.id = l.resource_id where r.status = 'published' and r.madhhab is null and l.available order by l.id limit 30"));
    const broken = (n: number) => Array.from({ length: n }, (_, i) => [2 * i, 2 * i + 1]);
    const each = (n: number, ids = lessons) => ids.map(({ id }) => ({ type: "lesson", id, position: 0, watched: broken(n), done: false, at: Date.now() }));
    // the attack as it was sent: 30 lessons of 5,000 stretches each
    expect((await save(...each(5000))).status).toBe(400);
    expect((await save(...each(501).slice(0, 1))).status).toBe(400);
    expect((await save({ type: "book", id: 1, last: 1, read: broken(501), at: 1 })).status).toBe(400);
    // 30 × 501 is more than a minute allows
    expect((await save(...each(500))).status).toBe(429);
    const user = await signIn("مفتت آخر");
    expect(await (await save(...each(500, lessons.slice(0, 20)))).json()).toEqual({ saved: 20 });
    expect((await save(...each(500, lessons.slice(20, 25)))).status).toBe(429);
    const kept = await one<{ n: number; pieces: number; bytes: number }>(
      "select count(*)::int n, max((select count(*) from unnest(watched)))::int pieces, max(pg_column_size(watched))::int bytes from lesson_progress where user_id = $1", [user]);
    expect(kept).toMatchObject({ n: 20, pieces: 200 });
    expect(kept.bytes).toBeLessThan(4000);
    expect(JSON.stringify((await loadProgress(user)).lessons).length).toBeLessThan(20 * 4000);
  });
  it("keeps a real watching session exactly as the browser has it", async () => {
    const user = await signIn("مشاهد");
    const { id } = await lesson();
    // watched in stretches of five seconds, with a jump now and then, and each save carries everything so far
    let watched: [number, number][] = [];
    for (let t = 0, n = 0; n < 120; n++, t += n % 7 ? 5 : 95) {
      watched = union(watched, [[t, t + 5]]);
      if (n % 10 === 9) expect((await save({ type: "lesson", id, position: t + 5, watched, done: false, at: Date.now() })).status).toBe(200);
    }
    expect(watched.length).toBeGreaterThan(10);
    expect((await loadProgress(user)).lessons[id]).toMatchObject({ watched, position: watched.at(-1)![1], done: false });
    // another device adds its own, and nothing is lost or added
    const other: [number, number][] = [[2, 9], [5000, 5100]];
    await save({ type: "lesson", id, position: 1, watched: other, done: false, at: 1 });
    expect((await loadProgress(user)).lessons[id].watched).toEqual(union(watched, other));
  });
  it("slows down a flood", async () => {
    await signIn("مستعجل");
    const all = await Promise.all(Array.from({ length: 241 }, () => save()));
    expect(all.at(-1)!.status).toBe(429);
  });
  it("saves a guest's whole history in one go, but not again and again", async () => {
    const user = await signIn("صاحب تاريخ");
    const ids = await asService((q) => q<{ id: number }>("select id from items order by id limit 1500"));
    const all = Array.from({ length: 3000 }, (_, i) => ({ type: "item", id: ids[i % ids.length].id, done: true }));
    expect(await (await save(...all)).json()).toEqual({ saved: 3000 });
    expect(Object.keys((await loadProgress(user)).items)).toHaveLength(ids.length);
    const next = await Promise.all(Array.from({ length: 4 }, () => save(...all)));
    expect(next.map((r) => r.status)).toEqual([200, 200, 200, 429]);
  });
  it("refuses a body that is far too long", async () => {
    await signIn("مطوّل");
    expect((await progress(post("/api/progress", `{"entries":[],"x":"${"a".repeat(2_000_001)}"}`))).status).toBe(400);
  });
});

describe("book text", () => {
  it("is unreachable without a hosting right", async () => {
    for (const [route, q] of [[pages, ""], [searchBook, "?q=نص"], [pdf, ""]] as const) expect((await route(get(`/x${q}`), params({ slug: LINKED }))).status).toBe(404);
  });
  it("serves windows of five pages, a printed page number and a search", async () => {
    const id = await hostBook(BOOK, "الزعفران");
    const at = (q: string) => pages(get(`/x${q}`), params({ slug: BOOK }));
    expect((await (await at("?from=3")).json()).pages.map((p: { seq: number }) => p.seq)).toEqual([3, 4, 5, 6, 7]);
    expect((await (await at("?from=abc")).json()).pages[0].seq).toBe(1);
    expect(await (await at("?label=105")).json()).toEqual({ seq: 5 });
    expect((await at("?label=999")).status).toBe(404);
    const find = async (q: string) => (await (await searchBook(get(`/x?q=${encodeURIComponent(q)}`), params({ slug: BOOK }))).json()).hits;
    // spelling differences do not matter
    expect((await find("الصفحه 9")).map((h: { seq: number }) => h.seq)).toEqual([9]);
    expect(await find("ا")).toEqual([]);

    const user = await signIn("قارئ");
    await progress(post("/api/progress", { entries: [{ type: "book", id, last: 4, read: [[1, 5]], at: Date.now() }] }));
    expect((await loadProgress(user)).books[id]).toMatchObject({ last: 4, read: [[1, 5]] });
  });
  it("streams a permitted PDF without revealing its private address", async () => {
    for (const k of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"]) vi.stubEnv(k, "test");
    await one("update resources set pdf_path = 'a b.pdf' where slug = $1", [BOOK]);
    const storage = vi.fn<(url: string, init: object) => Promise<Response>>(async () => new Response("%PDF", { status: 206, headers: { "content-range": "bytes 0-3/9" } }));
    vi.stubGlobal("fetch", storage);
    const r = await pdf(get("/x", { range: "bytes=0-3" }), params({ slug: BOOK }));
    expect([r.status, r.headers.get("content-type"), r.headers.get("content-range"), await r.text()]).toEqual([206, "application/pdf", "bytes 0-3/9", "%PDF"]);
    expect(storage.mock.calls[0][0]).toContain("/test/a%20b.pdf?X-Amz-Algorithm");
    expect(storage.mock.calls[0][1]).toEqual({ headers: { range: "bytes=0-3" } });
    storage.mockResolvedValueOnce(new Response("", { status: 500 }));
    expect((await pdf(get("/x"), params({ slug: BOOK }))).status).toBe(502);
  });
  it("limits how fast one address can read", async () => {
    const many = async (route: typeof pages | typeof searchBook | typeof pdf, n: number) => {
      let last = 0;
      for (let i = 0; i < n; i++) last = (await route(get("/x"), params({ slug: "none" }))).status;
      return last;
    };
    expect(await many(pages, 601)).toBe(429);
    expect(await many(searchBook, 301)).toBe(429);
    expect(await many(pdf, 1501)).toBe(429);
  });
});

describe("transcripts", () => {
  it("returns lines and finds them whatever their diacritics", async () => {
    const { id } = await transcribedLesson();
    const at = (q = "", x = String(id)) => transcript(get(`/x${q}`), params({ id: x }));
    const d = await (await at()).json();
    expect(d.source).toBe("faqieh");
    expect(d.segments).toHaveLength(5);
    expect(d.segments[1]).toEqual({ s: 10, e: 20, t: "سَطر تجريبي رقم 1" });
    expect(await (await at(`?q=${encodeURIComponent("سطر تجريبي رقم 3")}`)).json()).toEqual({ hits: [3] });
    expect((await at("", "abc")).status).toBe(404);
    expect((await at("", "99999999")).status).toBe(404);
    for (let i = 0; i < 600; i++) await at("", "99999999");
    expect((await at()).status).toBe(429);
  });
});

it("damaged addresses and words are refused or read as empty, never a server error", async () => {
  // the sample book and transcript were loaded by the tests above
  for (const slug of ["%E0%A4%A", "a\0b", "../x"]) for (const open of [pages, pdf, searchBook]) expect((await open(get("/x"), params({ slug }))).status).toBe(404);
  expect(await (await pages(get("/x?from=1e300"), params({ slug: BOOK }))).json()).toEqual({ pages: [] });
  expect((await pages(get("/x?label=1%00&volume=%00"), params({ slug: BOOK }))).status).toBe(404);
  expect((await (await searchBook(get(`/x?q=${encodeURIComponent("الزعفران\0")}`), params({ slug: BOOK }))).json()).hits.length).toBeGreaterThan(0);
  const l = await one<{ lesson_id: number }>("select lesson_id from transcript_segments limit 1");
  expect((await (await transcript(get("/x?q=%00"), params({ id: String(l.lesson_id) }))).json()).segments).toHaveLength(5);
  expect((await searchAll("النحو\0")).sciences.length).toBeGreaterThan(0);
});

describe("reports", () => {
  const send = (b: object, h?: Record<string, string>) => report(post("/api/reports", b, h));
  it("accepts a guest's report about something visible", async () => {
    const { id } = await lesson();
    expect((await send({ kind: "other", lessonId: id, body: "  ملاحظة  " })).status).toBe(201);
    expect(await one("select body, user_id from reports where lesson_id = $1", [id])).toEqual({ body: "ملاحظة", user_id: null });
  });
  it("stops taking reports when very many are open, so that nobody can fill the database", async () => {
    const { id } = await lesson();
    expect((await send({ kind: "other", lessonId: id, body: "أ\0ب" })).status).toBe(201);
    expect(await one("select 1 ok from reports where body = 'أب'")).toEqual({ ok: 1 });
    await asService((q) => q("insert into reports (kind, body) select 'other', 'كثير' from generate_series(1, 2000)"));
    expect((await send({ kind: "other", lessonId: id })).status).toBe(429);
    await asService((q) => q("update reports set resolved_at = now() where body = 'كثير'"));
    expect((await send({ kind: "other", lessonId: id })).status).toBe(201);
  });
  it("keeps room for learners with an account when guests fill theirs, and no account can fill that room", async () => {
    await asService((q) => q("delete from reports"));
    await asService((q) => q("insert into reports (kind, body) select 'other', 'كثير' from generate_series(1, 1500)"));
    expect((await send({ kind: "other" })).status).toBe(429);
    const user = await signIn("صاحب بلاغ");
    expect((await send({ kind: "other", body: "حقيقي" })).status).toBe(201);
    expect(await one("select user_id from reports where body = 'حقيقي'")).toEqual({ user_id: user });
    // ten a day for one account, whatever address they come from
    await asService((q) => q("insert into reports (kind, body, user_id) select 'other', 'كثير', $1 from generate_series(1, 8)", [user]));
    expect((await send({ kind: "other" })).status).toBe(201);
    expect((await send({ kind: "other" })).status).toBe(429);
    await asService((q) => q("update reports set created_at = now() - interval '25 hours' where user_id = $1", [user]));
    expect((await send({ kind: "other" })).status).toBe(201);
    await signIn("صاحب بلاغ آخر");
    expect((await send({ kind: "other" })).status).toBe(201);
    await asService((q) => q("insert into reports (kind, body) select 'other', 'كثير' from generate_series(1, 500)"));
    expect((await send({ kind: "other" })).status).toBe(429);
    await asService((q) => q("delete from reports"));
  });
  it("keeps one open report per broken video", async () => {
    const user = await signIn("مبلغ");
    const { id } = await one<{ id: number }>("select id from lessons where available order by id desc limit 1");
    await send({ kind: "broken_video", lessonId: id });
    await send({ kind: "broken_video", lessonId: id });
    expect(await one("select count(*)::int n, min(user_id::text) u from reports where kind = 'broken_video' and lesson_id = $1", [id])).toEqual({ n: 1, u: user });
  });
  it("refuses bad input, other sites, hidden targets and floods", async () => {
    expect((await send({ kind: "other" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await send({ kind: "wrong_answer" })).status).toBe(400);
    expect((await send({ kind: "other", lessonId: 99_999_999 })).status).toBe(404);
    const hidden = await one<{ id: number }>("select id from resources where madhhab = 'shafii' limit 1");
    await school(false);
    expect((await send({ kind: "rights", resourceId: hidden.id })).status).toBe(404);
    await school(true);
    for (let i = 0; i < 10; i++) await send({ kind: "nope" });
    expect((await send({ kind: "rights" })).status).toBe(429);
  });
});
