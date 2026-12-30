/** The functions of lib/ that read the catalogue and a learner's place, asked directly, over the real curriculum. */
import { describe, expect, it } from "vitest";
import { hostedBook } from "@/lib/books";
import { getBook, getHome, getLesson, getScience, getStages, type ItemView } from "@/lib/catalog";
import { asService } from "@/lib/db";
import { enrolledProgress } from "@/lib/enrolled";
import { canOpen, isAudio, isFile, openLinks } from "@/lib/hrefs";
import { lastPlace } from "@/lib/last";
import { loadProgress, saveEntries } from "@/lib/user-progress";
import { BOOK, hostBook, LINKED, one, school, signIn, transcribedLesson, withDatabase } from "./helpers";

withDatabase();
/** Rows of supabase/seed.sql. */
const SOUND = "shrh-alfwakh-aljnya", BARE = "alasas-fy-alsrf", VOLUMES = "mjmwa-alftawa", SERIES = "mdkhl-ila-alm-allgha";
const items = (stages: Awaited<ReturnType<typeof getStages>>): ItemView[] => stages.flatMap((s) => s.groups.flatMap((g) => g.items));

describe("the home page's list", () => {
  it("holds every science once, under its field and its root, in the book's order", async () => {
    const roots = await getHome();
    expect(roots.length).toBeGreaterThan(1);
    const fields = roots.flatMap((r) => r.fields);
    const sciences = fields.flatMap((f) => f.sciences);
    // STATUS.md: 75 sciences in 8 fields
    expect(fields).toHaveLength(8);
    expect(sciences).toHaveLength(75);
    const slugs = [...roots, ...fields, ...sciences].map((x) => x.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const s of sciences) {
      expect(s.stages, s.slug).toBeGreaterThan(0);
      expect(s.refs, s.slug).toBeGreaterThan(0);
    }
    expect(fields.filter((f) => f.soon)).toEqual([]);
    expect(roots.every((r) => r.authorNote === null || r.authorNote.trim().length > 0)).toBe(true);
  });

  it("counts a science's stages and titles as its own page shows them", async () => {
    const home = (await getHome()).flatMap((r) => r.fields).flatMap((f) => f.sciences);
    for (const slug of ["nahw", "sarf", "tarikh-alnahw", "irab-alquran"]) {
      const listed = home.find((s) => s.slug === slug)!;
      const science = (await getScience(slug))!;
      expect(science.id).toBe(listed.id);
      const main = science.stages.filter((s) => s.title.startsWith("المرحلة"));
      expect(listed.stages, slug).toBe(main.length || science.stages.length);
      expect(listed.refs, slug).toBe(new Set(items(science.stages).map((i) => i.resourceId)).size);
    }
  });

  it("leaves out the sciences of a school that is switched off", async () => {
    await school(false);
    const hidden = (await getHome()).flatMap((r) => r.fields).flatMap((f) => f.sciences);
    await school(true);
    expect(hidden.find((s) => s.slug === "fiqh-madhhabi")).toBeUndefined();
    expect((await getHome()).flatMap((r) => r.fields).flatMap((f) => f.sciences).find((s) => s.slug === "fiqh-madhhabi")).toBeDefined();
  });
});

describe("a science", () => {
  it("has its field, its stages in order, and steps that are never empty", async () => {
    const s = (await getScience("nahw"))!;
    expect(s).toMatchObject({ slug: "nahw", title: "النحو", field: { slug: "arabiyya" } });
    expect(s.stages.map((t) => t.number)).toEqual(s.stages.map((_, n) => n + 1));
    expect(await getStages(s.id)).toEqual(s.stages);
    for (const stage of s.stages) {
      expect(stage.authorNote?.trim(), stage.title).toBeTruthy();
      expect(stage.pending).toBe(0);
      for (const g of stage.groups) {
        expect(g.items.length).toBeGreaterThan(0);
        if (g.rule === "choose") expect(new Set(g.items.map((i) => i.option)).size).toBeGreaterThanOrEqual(g.chooseN ?? 1);
      }
    }
    expect(await getScience("none")).toBeNull();
    expect(await getScience("nahw'; drop table sciences; --")).toBeNull();
    expect(await getStages(987654321)).toEqual([]);
  });

  it("every title says truthfully how it opens", async () => {
    for (const slug of ["nahw", "sarf", "tarikh-alnahw", "fatwa"]) {
      for (const i of items((await getScience(slug))!.stages)) {
        const where = `${slug}/${i.slug}`;
        if (i.access === "video") {
          expect(i.lessonCount, where).toBeGreaterThan(0);
          expect(i.lessons.length, where).toBeGreaterThanOrEqual(i.lessonCount);
        } else expect(i.lessonCount, where).toBe(0);
        if (i.access === "none") expect(i.links, where).toEqual([]);
        if (i.access === "link") expect(i.links.length, where).toBeGreaterThan(0);
        // no book has a recorded right to be hosted, so none is served from here
        expect(["video", "link", "none"], where).toContain(i.access);
        expect(i.pages, where).toBeNull();
        for (const l of i.links) expect(l.url, where).toMatch(/^https?:\/\/\S+$/);
      }
    }
    const sarf = items((await getScience("sarf"))!.stages);
    expect(sarf.find((i) => i.slug === BARE)).toMatchObject({ access: "none", links: [], kind: "book" });
    expect(canOpen(sarf.find((i) => i.slug === BARE)!)).toBe(false);
  });
});

describe("a title's page", () => {
  it("a book opens at its source, with the place it stands in", async () => {
    const b = (await getBook(LINKED))!;
    expect(b).toMatchObject({ slug: LINKED, title: "شرح الآجرومية", kind: "book", access: "link", pages: null, sections: [] });
    expect(b.context).toMatchObject({ scienceSlug: "nahw", stage: 1 });
    expect(b.itemId).toEqual(expect.any(Number));
    expect(openLinks(b.links)).toEqual([{ url: expect.stringMatching(/^https:\/\/.+\.pdf$/), part: null }]);
  });

  it("volumes come in their order, each with its own file", async () => {
    const links = openLinks((await getBook(VOLUMES))!.links);
    expect(links).toHaveLength(37);
    expect(links.every((l) => isFile(l.url) && l.part)).toBe(true);
    expect(new Set(links.map((l) => l.url)).size).toBe(37);
  });

  it("a title without a link has a page that says so, and a series of sound files is shown like a book", async () => {
    expect(await getBook(BARE)).toMatchObject({ access: "none", links: [], title: "الأساس في الصرف" });
    const sound = (await getBook(SOUND))!;
    expect(sound.kind).toMatch(/^video/);
    expect(sound.access).toBe("link");
    expect(sound.links.length).toBeGreaterThan(5);
    expect(sound.links.every((l) => isAudio(l.url))).toBe(true);
  });

  it("a series with lessons has no such page, and neither has an unknown or a hidden title", async () => {
    expect(await getBook(SERIES)).toBeNull();
    expect(await getBook("none")).toBeNull();
    expect(await getBook("")).toBeNull();
    await school(false);
    const hidden = await getBook("mnhaj-altalbyn");
    await school(true);
    expect(hidden).toBeNull();
    expect(await getBook("mnhaj-altalbyn")).not.toBeNull();
  });
});

describe("a lesson's page", () => {
  it("knows its series in order, its place in the path, and shows a transcript only when there is one", async () => {
    const first = await one<{ id: number; resource_id: number; n: number }>(
      "select l.id, l.resource_id, (select count(*)::int from lessons where resource_id = l.resource_id and number >= 0) n from lessons l join resources r on r.id = l.resource_id where r.slug = $1 order by l.number limit 1", [SERIES]);
    const page = (await getLesson(first.id))!;
    expect(page.lesson).toMatchObject({ id: first.id, available: true });
    expect(page.lesson.youtubeId).toMatch(/^[\w-]{11}$/);
    expect(page.resource).toMatchObject({ slug: SERIES, kind: "video_series" });
    expect(page.lessons).toHaveLength(first.n);
    expect(page.lessons[0].id).toBe(first.id);
    expect(page.lessons.map((l) => l.number)).toEqual([...page.lessons.map((l) => l.number)].sort((a, b) => a - b));
    expect(page.context).toMatchObject({ scienceSlug: "tarikh-alnahw", stage: 1 });
    expect(page.transcript).toBe(false);
    const { id } = await transcribedLesson();
    expect((await getLesson(id))!.transcript).toBe(true);
    expect(await getLesson(987654321)).toBeNull();
  });
});

describe("stored text", () => {
  it("is given out for a book with a recorded right only, whatever the address looks like", async () => {
    expect(await hostedBook(LINKED, null)).toBeNull();
    expect(await hostedBook(BARE, null)).toBeNull();
    expect(await hostedBook(SERIES, null)).toBeNull();
    for (const slug of ["none", "", "../etc", "A", "a b", "a'--", `${BOOK}%00`]) expect(await hostedBook(slug, null), slug).toBeNull();
    const id = await hostBook(BOOK, "الياسمين");
    expect(await hostedBook(BOOK, null)).toEqual({ id, pdf_path: null });
    const learner = await signIn("قارئ النص");
    expect(await hostedBook(BOOK, learner)).toEqual({ id, pdf_path: null });
    // the owner takes the right back: the text is closed again at once
    await asService((q) => q("update resources set rights = 'link_only' where id = $1", [id]));
    expect(await hostedBook(BOOK, null)).toBeNull();
    await asService((q) => q("update resources set rights = 'unknown', text_from = 'none', page_count = null where id = $1", [id]));
  });
});

describe("a learner's place and progress", () => {
  it("the last place is the newest of the lessons and books, and nothing for a new learner", async () => {
    const user = await signIn("صاحب موضع");
    expect(await lastPlace(user)).toBeNull();
    const l = await one<{ id: number; title: string; series: string }>("select l.id, l.title, r.title series from lessons l join resources r on r.id = l.resource_id where r.slug = $1 order by l.number limit 1", [SERIES]);
    await saveEntries(user, [{ type: "lesson", id: l.id, position: 30, watched: [[0, 30]], done: false, at: Date.now() - 60_000 }]);
    expect(await lastPlace(user)).toEqual({ href: `/learn/lesson/${l.id}`, title: l.title, sub: l.series });
    // another learner's place is their own
    expect(await lastPlace(await signIn("آخر"))).toBeNull();
  });

  it("progress is listed for the sciences a learner opened, one value for each stage", async () => {
    const user = await signIn("صاحب تقدم");
    expect(await enrolledProgress(user)).toEqual(new Map());
    const nahw = (await getScience("nahw"))!;
    const first = nahw.stages[0].groups[0].items[0];
    await saveEntries(user, [{ type: "enroll", id: nahw.id }, { type: "item", id: first.id, done: true }, { type: "enroll", id: 987654321 }]);
    const mine = await enrolledProgress(user);
    expect([...mine.keys()]).toEqual([nahw.id]);
    const { steps, total } = mine.get(nahw.id)!;
    expect(steps).toHaveLength(nahw.stages.length);
    expect(steps[0]).toBeGreaterThan(0);
    expect(steps[0]).toBeLessThan(1);
    expect(steps.slice(1).every((v) => v === 0 || v === null)).toBe(true);
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThan(steps[0]!);
    expect(await enrolledProgress(await signIn("لم يبدأ"))).toEqual(new Map());
  });

  it("asked for one science, it brings that science's lessons only; a guest has none", async () => {
    const user = await signIn("دارس علمين");
    const l = await one<{ id: number }>("select l.id from lessons l join resources r on r.id = l.resource_id where r.slug = $1 order by l.number limit 1", [SERIES]);
    await saveEntries(user, [{ type: "lesson", id: l.id, position: 12, watched: [[0, 12]], done: false, at: Date.now() }]);
    const [history, grammar] = await Promise.all([getScience("tarikh-alnahw"), getScience("nahw")]);
    expect((await loadProgress(user)).lessons[l.id]).toMatchObject({ position: 12, watched: [[0, 12]], done: false });
    expect((await loadProgress(user, history!.id)).lessons[l.id]).toMatchObject({ position: 12 });
    expect((await loadProgress(user, grammar!.id)).lessons).toEqual({});
    expect(await loadProgress(null)).toEqual({ lessons: {}, books: {}, items: {}, choices: {} });
    expect(await loadProgress(null, history!.id)).toEqual({ lessons: {}, books: {}, items: {}, choices: {} });
  });
});
