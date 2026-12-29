import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import About from "@/app/(public)/about/page";
import Login from "@/app/(public)/login/page";
import Kitab from "@/app/(public)/kitab/page";
import Privacy from "@/app/(public)/privacy/page";
import Home from "@/app/(public)/page";
import Science, { generateMetadata as scienceMeta } from "@/app/(public)/science/[slug]/page";
import Search from "@/app/(public)/search/page";
import Account from "@/app/(learn)/account/page";
import Book, { generateMetadata as bookMeta } from "@/app/(learn)/learn/book/[slug]/page";
import Lesson, { generateMetadata as lessonMeta } from "@/app/(learn)/learn/lesson/[id]/page";
import Series from "@/app/(learn)/learn/series/[slug]/page";
import { GET as googleLogin } from "@/app/auth/google/route";
import Layout from "@/app/layout";
import NotFound from "@/app/not-found";
import { SiteFooter } from "@/components/site-footer";
import { asService } from "@/lib/db";
import { allow, clientIp } from "@/lib/http";
import { m } from "@/lib/i18n";
import { saveEntries } from "@/lib/user-progress";
import { get, BOOK, hostBook, LINKED, one, params, school, signIn, transcribedLesson, withDatabase } from "./helpers";

withDatabase();
let lesson: { id: number; resource_id: number };
beforeAll(async () => {
  await hostBook(BOOK, "الزعفران");
  lesson = await transcribedLesson();
});
const html = async (page: Promise<React.ReactNode> | React.ReactNode) => renderToStaticMarkup(<>{await page}</>);
const query = <T extends object>(q: T = {} as T) => ({ searchParams: Promise.resolve(q) });
const book = (slug: string, q = {}) => html(Book({ ...params({ slug }), ...query(q) }));
const science = (slug: string, q = {}) => html(Science({ ...params({ slug }), ...query(q) }));

describe("frame of every page", () => {
  it("has no removed links, for a guest or a learner", async () => {
    const guest = await html(Layout({ children: "محتوى" }));
    expect(guest).toContain('dir="rtl"');
    expect(guest).toContain(m.nav.login);
    await signIn("متعلم");
    const learner = await html(Layout({ children: "محتوى" }));
    expect(learner).toContain("متعلم");
    for (const page of [guest, learner]) for (const gone of ["/dashboard", "/notes", "/assistant", "/admin", "لوحتي", "ملاحظاتي", "محادثاتي", "الإدارة"]) expect(page).not.toContain(gone);
  });
});

describe("the source book's page", () => {
  it("names the book and its author, and opens the full file in a new tab or saves it", async () => {
    const h = await html(Kitab());
    const t = m.pages.kitab;
    for (const x of [t.title, t.subtitle, t.author, ...t.body, ...t.chapters]) expect(h).toContain(x);
    expect(h).toMatch(/<a href="https:\/\/drive\.google\.com\/file\/d\/[\w-]+\/view" target="_blank" rel="noopener"/);
    expect(h).toMatch(/<a href="https:\/\/drive\.google\.com\/uc\?export=download&amp;id=[\w-]+"/);
  });
});

describe("home", () => {
  it("lists the sciences, and marks what is coming soon", async () => {
    const h = await html(Home());
    expect(h).toContain('href="/science/nahw"');
    // the owner's advice comes before everything else
    expect(h.indexOf(m.home.readFirst)).toBeGreaterThan(0);
    expect(h.indexOf(m.home.readFirst)).toBeLessThan(h.indexOf("<h1"));
    expect(h).toContain('href="/kitab"');
    expect(h).not.toContain(m.home.soon);
    await school(false);
    expect(await html(Home())).toContain(m.home.soon);
    await school(true);
    expect(h).not.toContain(m.home.continue);
  });
  it("shows a learner where they stopped and how far they are", async () => {
    const user = await signIn("عائد");
    const { id } = await one<{ id: number }>("select s.science_id id from items i join step_groups g on g.id = i.group_id join stages s on s.id = g.stage_id where i.resource_id = $1 limit 1", [lesson.resource_id]);
    await asService((q) => q("insert into enrollments (user_id, science_id) values ($1, $2)", [user, id]));
    await saveEntries(user, [{ type: "lesson", id: lesson.id, position: 300, watched: [[0, 300]], done: true, at: Date.now() }]);
    const h = await html(Home());
    expect(h).toContain(m.home.continue);
    expect(h).toContain(`/learn/lesson/${lesson.id}`);
    expect(h).toMatch(/أُنجز [٠-٩]+٪/);
  });
});

describe("a science", () => {
  it("opens the asked stage, and the first one otherwise", async () => {
    expect(await science("nahw", { stage: "2" })).toMatch(/<h2[^>]*>المرحلة الثانية/);
    expect(await science("nahw", { stage: "99" })).toMatch(/<h2[^>]*>المرحلة الأولى/);
    expect(await scienceMeta({ ...params({ slug: "nahw" }), ...query() })).toEqual({ title: "النحو" });
  });
  it("is not found when unknown or hidden, and a field goes back home", async () => {
    for (const slug of ["none"]) await expect(science(slug)).rejects.toThrow("NOT_FOUND");
    await school(false);
    for (const slug of ["fiqh-madhhabi", "masail-alusul"]) await expect(science(slug)).rejects.toThrow("NOT_FOUND");
    await school(true);
    for (const slug of ["fiqh-madhhabi", "masail-alusul"]) expect(await science(slug)).toContain("<h2");
    expect(await scienceMeta({ ...params({ slug: "none" }), ...query() })).toEqual({});
    await expect(science("fiqh")).rejects.toThrow("REDIRECT /#fiqh");
  });
  it("shows the introductions and the stage's text open, and those of the home page closed", async () => {
    const h = await science("nahw");
    expect(h).toContain(m.science.authorNote);
    expect(h.match(/<details[^>]* open/g)).toHaveLength(3);
    expect(await html(Home())).not.toMatch(/<details[^>]* open/);
  });
  it("lists books without a mark or an outside link", async () => {
    const h = await science("nahw", { stage: "1" });
    expect(h).toContain(`/learn/book/${LINKED}?item=`);
    expect(h).not.toContain('target="_blank"');
    expect(h).not.toContain(m.item.markRead);
  });
});

describe("a book", () => {
  it("offers one button that opens it in a new tab", async () => {
    const h = await book(LINKED);
    expect(h).toMatch(/<a href="https:[^"]+" target="_blank"[^>]*>.*?فتح الكتب/);
    expect(h).toContain(m.item.markRead);
    expect(await bookMeta({ ...params({ slug: LINKED }), ...query() })).toEqual({ title: "شرح الآجرومية" });
  });
  it("lists its volumes", async () => {
    const h = await book("shrh-mshkl-alathar");
    expect((h.match(/target="_blank"/g) ?? []).length).toBeGreaterThan(5);
    expect(h).toContain("المجلد ١");
  });
  it("marks the place it was opened from", async () => {
    const twice = await one<{ slug: string; items: number[] }>(
      "select r.slug, array_agg(i.id order by i.id)::int[] items from resources r join items i on i.resource_id = r.id where r.kind = 'book' and r.status = 'published' and r.madhhab is null group by r.id having count(*) > 1 limit 1");
    const page = async (item?: string) => (await Book({ ...params({ slug: twice.slug }), ...query({ item }) })).props.book.itemId;
    expect(await page()).toBe(twice.items[0]);
    expect(await page(String(twice.items[1]))).toBe(twice.items[1]);
    expect(await page("99999999")).toBe(twice.items[0]);
  });
  it("opens hosted text at a page, and is not found when hidden", async () => {
    expect((await Book({ ...params({ slug: BOOK }), ...query({ p: "3" }) })).props).toMatchObject({ openAt: 3, book: { access: "text", pages: 12 } });
    expect((await Book({ ...params({ slug: BOOK }), ...query({ p: "-1" }) })).props.openAt).toBeNull();
    expect(await book("mnhaj-altalbyn")).toContain("منهاج الطالبين");
    await school(false);
    await expect(book("mnhaj-altalbyn")).rejects.toThrow("NOT_FOUND");
    await school(true);
    expect(await bookMeta({ ...params({ slug: "none" }), ...query() })).toEqual({});
  });
});

describe("a lesson and its series", () => {
  const page = (id: string, q = {}) => Lesson({ ...params({ id }), ...query(q) });
  it("shows the player's page and starts at the asked second", async () => {
    expect(await html(page(String(lesson.id)))).toContain(m.lesson.finish);
    expect((await page(String(lesson.id), { t: "42.9" })).props.startAt).toBe(42);
    expect((await page(String(lesson.id), { t: "x" })).props.startAt).toBeNull();
    expect((await lessonMeta({ ...params({ id: String(lesson.id) }), ...query() })).title).toBeTruthy();
  });
  it("is not found for a bad or unknown number", async () => {
    for (const id of ["abc", "99999999"]) {
      await expect(page(id)).rejects.toThrow("NOT_FOUND");
      expect(await lessonMeta({ ...params({ id }), ...query() })).toEqual({});
    }
  });
  it("a series opens its first unfinished lesson", async () => {
    const { slug } = await one<{ slug: string }>("select slug from resources where id = $1", [lesson.resource_id]);
    await expect(Series(params({ slug }))).rejects.toThrow(`REDIRECT /learn/lesson/${lesson.id}`);
    const user = await signIn("متابع");
    await saveEntries(user, [{ type: "lesson", id: lesson.id, position: 1, watched: [], done: true, at: Date.now() }]);
    await expect(Series(params({ slug }))).rejects.toThrow(/REDIRECT \/learn\/lesson\/(?!undefined)/);
    // a series of sound files has no lessons here: its links are on a page like a book's, also from the search
    await expect(Series(params({ slug: "shrh-alfwakh-aljnya" }))).rejects.toThrow("REDIRECT /learn/book/shrh-alfwakh-aljnya");
    expect(await book("shrh-alfwakh-aljnya")).toContain("الفواكه الجنية");
    await expect(Series(params({ slug: "none" }))).rejects.toThrow("REDIRECT /learn/book/none");
    await expect(book("none")).rejects.toThrow("NOT_FOUND");
  });
});

describe("search", () => {
  const search = (q?: string | string[]) => html(Search(query({ q })));
  it("groups sciences, books, lessons and text", async () => {
    const h = await search("النحو");
    for (const t of [m.search.sciences, m.search.lessons]) expect(h).toContain(t);
    expect(await search(["الآجرومية", "x"])).toContain(m.search.books);
    const text = await search("الزعفران");
    expect(text).toContain(m.search.texts);
    expect(text).toContain(`/learn/book/${BOOK}?p=`);
    expect(await search("الياقوت")).toContain(`/learn/lesson/${lesson.id}?t=0`);
  });
  it("says when nothing is found, and waits for two letters", async () => {
    expect(await search("قققق")).toContain("لا نتائج");
    expect(await search("ا")).not.toContain("لا نتائج");
    expect(await search()).toContain('role="search"');
    expect(await search("منهاج الطالبين")).toContain("mnhaj-altalbyn");
    await school(false);
    expect(await search("منهاج الطالبين")).not.toContain("mnhaj-altalbyn");
    await school(true);
  });
});

describe("login and account", () => {
  it("says what is missing until Google's keys are set, and sends a signed-in learner on", async () => {
    const h = await html(Login(query({ failed: "1" })));
    for (const x of [m.login.off, m.login.failed, m.login.guest]) expect(h).toContain(x);
    expect(h).not.toContain("/auth/google");
    expect((await googleLogin(get("/auth/google"))).headers.get("location")).toBe("http://app.test/login?failed=1");
    // ?next=/a&next=/b arrives as a list, and is read as no address at all
    expect(await html(Login(query({ next: ["/account", "/about"], failed: ["1", "2"] })))).toContain(m.login.guest);
    await signIn("داخل");
    await expect(html(Login(query()))).rejects.toThrow(/^REDIRECT \/$/);
    await expect(html(Login(query({ next: "/account" })))).rejects.toThrow("REDIRECT /account");
    for (const next of ["/\t/evil.example", "/.//evil.example"]) await expect(html(Login(query({ next })))).rejects.toThrow(/^REDIRECT \/$/);
    await expect(html(Login(query({ next: ["/account", "/about"] })))).rejects.toThrow(/^REDIRECT \/$/);
  });
  it("a search parameter given twice is read as missing or as its first value, never a server error", async () => {
    const twice = ["2", "3"];
    expect((await Lesson({ ...params({ id: String(lesson.id) }), ...query({ t: twice }) })).props.startAt).toBeNull();
    expect((await Book({ ...params({ slug: LINKED }), ...query({ p: twice, item: twice }) })).props.openAt).toBeNull();
    expect(await science("nahw", { stage: twice })).toContain("النحو");
  });
  it("asks a new learner for a name before anything else", async () => {
    const id = await signIn("جديد");
    const page = () => html(Layout({ children: "محتوى الصفحة" }));
    expect(await page()).toContain("محتوى الصفحة");
    await asService((q) => q("update profiles set display_name = null where user_id = $1", [id]));
    const h = await page();
    expect(h).toContain(m.login.askName);
    expect(h).not.toContain("محتوى الصفحة");
  });
  it("the account page needs an account", async () => {
    await expect(html(Account())).rejects.toThrow("REDIRECT /login?next=/account");
    await signIn("صاحب حساب");
    expect(await html(Account())).toContain('value="صاحب حساب"');
  });
});

it("the information and privacy pages show their text, and the footer leads only to them", async () => {
  const h = await html(About());
  for (const line of m.pages.about.body) expect(h).toContain(line);
  expect(h).not.toContain("الشافعي");
  const foot = await html(<SiteFooter />);
  expect(foot.match(/href="[^"]+"/g)).toEqual(['href="/about"', 'href="/privacy"']);
  const p = await html(Privacy());
  for (const s of m.pages.privacy.sections) for (const line of [s.title, ...s.body]) expect(p).toContain(line);
  expect(p).toContain(m.pages.privacy.report);
  expect(p).not.toMatch(/mailto:|@/);
  // the page names these buttons
  expect(m.pages.privacy.sections.flatMap((s) => s.body).join()).toContain(`«${m.account.title}»، ثم اختر «${m.account.delete}»`);
  expect(foot).toContain(m.footer.mistakes);
  expect(await html(<NotFound />)).toContain(m.common.notFound);
});
it("one address cannot search without end", async () => {
  const search = () => html(Search(query({ q: "النحو" })));
  expect(await search()).not.toContain(m.search.busy);
  // the rest of this minute's searches, without waiting for each
  allow(`search:${await clientIp()}`, 300, 299);
  expect(await search()).toContain(m.search.busy);
});
it("names the site in Arabic for the browser tab and the phone's home screen, with its logo", async () => {
  const { default: manifest } = await import("@/app/manifest");
  const { metadata } = await import("@/app/layout");
  expect(manifest()).toMatchObject({ name: m.app.name, short_name: m.app.name, lang: "ar", dir: "rtl", display: "browser" });
  expect(manifest().icons?.map((i) => i.src)).toEqual(["/icon-192.png", "/icon-512.png", "/icon-512.png"]);
  expect(metadata).toMatchObject({ title: { default: m.app.name, template: `%s – ${m.app.name}` }, applicationName: m.app.name, appleWebApp: { title: m.app.name } });
  const header = await html(Layout({ children: "" }));
  expect(header).toContain('<rect width="64" height="64" rx="14" fill="#1d5080"');
});
it("no page mentions the removed assistant", async () => {
  await signIn("باحث");
  const pages = [Home(), Login(query()).catch(() => null), About(), Account(), Lesson({ ...params({ id: String(lesson.id) }), ...query() }), Layout({ children: "" })];
  for (const h of [await science("nahw"), await science("ayat-alahkam"), await book(BOOK), await book(LINKED), ...(await Promise.all(pages.map(html)))])
    expect(h).not.toMatch(/المساعد|اسأل المعل|لا يقدّم فتاوى/);
});
it("a learner's page never shows another learner's progress, also with content kept in memory", async () => {
  vi.stubEnv("CONTENT_CACHE_SECONDS", "60");
  const { id } = await one<{ id: number }>("select id from sciences where slug = 'nahw'");
  const first = await signIn("الأول");
  await asService((q) => q("insert into item_completions (user_id, item_id) select $1, i.id from items i join step_groups g on g.id = i.group_id join stages s on s.id = g.stage_id where s.science_id = $2", [first, id]));
  await asService((q) => q("insert into enrollments (user_id, science_id) values ($1, $2)", [first, id]));
  const [mineHome, mine] = [await html(Home()), await science("nahw")];
  expect(mineHome).toMatch(/أُنجز [٠-٩]+٪/);
  await signIn("الثاني");
  expect(await html(Home())).not.toMatch(/أُنجز [٠-٩]+٪/);
  expect(await science("nahw")).not.toBe(mine);
  (globalThis as unknown as { __maarijCache: Map<string, unknown> }).__maarijCache.clear();
});
it("an empty database says so", async () => {
  await asService(async (q) => {
    await q("update sciences set status = 'draft'");
  });
  expect(await html(Home())).toContain(m.home.empty);
  await asService((q) => q("update sciences set status = 'published'"));
});
