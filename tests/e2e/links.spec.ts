/**
 * Walks the running app from the home page and follows every link that stays inside it. No browser is needed: the
 * pages are read as a guest's HTML. Every science, stage and title page is opened; of the lessons, the one each
 * series opens at and a fixed sample of the rest (the same ones at every run). Nothing outside the site is asked for:
 * outside links are only read and checked for their form. Whether they still answer is the work of
 * `pnpm links` (scripts/check-links.mjs), which never runs here.
 */
import { expect, test, type APIRequestContext } from "@playwright/test";
import { m } from "./helpers";

type Anchor = { href: string; target: string | null; rel: string | null };
type Seen = { status: number; from: string; location?: string; anchors: Anchor[]; html: string };

const SAMPLE_LESSONS = 250;
/** On a slow computer the sample shrinks, so that the walk always ends in time. */
const SLOW_MS = 90_000;
const AT_ONCE = 6;
/** Addresses that answer by sending the visitor on, and where to: the login button goes to Google (here, its stand-in). */
const REDIRECTS: Record<string, (to: string) => boolean> = { "/auth/google?next=%2F": (to) => to.startsWith(`${process.env.GOOGLE_AUTH_URL}?`) };
const GONE = /^\/(dashboard|notes|assistant|admin|sources|terms|api)(\/|$|\?)/;

const pages = new Map<string, Seen>();
const outside = new Map<string, { from: string; a: Anchor }[]>();
let lessonsSkipped = 0;
let took = 0;

const attr = (tag: string, name: string) => {
  const v = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
  return v === undefined ? null : v.replaceAll("&amp;", "&").replaceAll("&quot;", '"').replaceAll("&#x27;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">");
};
const anchorsOf = (html: string): Anchor[] =>
  [...html.matchAll(/<a\s[^>]*>/g)].map(([tag]) => ({ href: attr(tag, "href") ?? "", target: attr(tag, "target"), rel: attr(tag, "rel") }));

/** The same lessons at every run: a small generator with a fixed start, so a failure can be repeated. */
function sample<T>(all: T[], n: number, seed = 20261230): T[] {
  let s = seed;
  const next = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const list = [...all];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list.slice(0, n);
}

async function crawl(request: APIRequestContext) {
  const queue: { path: string; from: string }[] = [{ path: "/", from: "(start)" }];
  const queued = new Set(["/"]);
  const lessons = new Map<string, string>();
  const add = (href: string, from: string, direct: boolean) => {
    if (href.startsWith("#") || /^(mailto|tel|javascript|x-safari-https?):/i.test(href)) return;
    const u = new URL(href, `http://site${from}`);
    if (u.origin !== "http://site") return;
    const path = u.pathname + u.search;
    if (queued.has(path)) return;
    // a lesson's page lists the whole series: those are sampled later, the ones a stage or a search leads to are all opened
    if (!direct && /^\/learn\/lesson\/\d+$/.test(path)) return void (lessons.has(path) || lessons.set(path, from));
    queued.add(path);
    queue.push({ path, from });
  };
  const open = async ({ path, from }: { path: string; from: string }) => {
    const r = await request.get(path, { maxRedirects: 0 });
    const type = r.headers()["content-type"] ?? "";
    const html = type.startsWith("text/html") ? await r.text() : "";
    const anchors = r.status() === 200 ? anchorsOf(html) : [];
    // the page as it is drawn, without the scripts that repeat it
    pages.set(path, { status: r.status(), from, location: r.headers().location, anchors, html: html.replace(/<script[\s\S]*?<\/script>/g, "") });
    const lesson = /^\/learn\/lesson\//.test(path);
    for (const a of anchors) {
      if (/^https?:/i.test(a.href) || a.href.startsWith("//")) outside.set(a.href, [...(outside.get(a.href) ?? []), { from: path, a }]);
      else add(a.href, path, !lesson);
    }
  };
  const drain = async () => {
    for (;;) {
      const next = queue.shift();
      if (!next) return;
      await open(next);
    }
  };
  const all = async () => {
    // several at once; a worker that finds the queue empty stops, so go round until nothing new turns up
    while (queue.length) await Promise.all(Array.from({ length: AT_ONCE }, drain));
  };
  const start = Date.now();
  await all();
  const rest = [...lessons].filter(([path]) => !queued.has(path)).sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));
  const chosen = sample(rest, Date.now() - start > SLOW_MS ? SAMPLE_LESSONS / 5 : SAMPLE_LESSONS);
  lessonsSkipped = rest.length - chosen.length;
  for (const [path, from] of chosen) {
    queued.add(path);
    queue.push({ path, from });
  }
  await all();
}

test.beforeAll(async ({ playwright }, info) => {
  test.setTimeout(240_000);
  const request = await playwright.request.newContext({ baseURL: info.project.use.baseURL });
  const start = Date.now();
  await crawl(request);
  took = Date.now() - start;
  await request.dispose();
});

const of = (kind: RegExp) => [...pages].filter(([path]) => kind.test(path));
const SCIENCE = /^\/science\/[a-z0-9-]+(\?stage=\d+)?$/;
const BOOK = /^\/learn\/book\/[a-z0-9-]+(\?item=\d+)?$/;
const LESSON = /^\/learn\/lesson\/\d+$/;

test("the walk reaches the whole app", async () => {
  const count = { sciences: of(/^\/science\/[a-z0-9-]+$/).length, stages: of(/^\/science\/[a-z0-9-]+\?stage=\d+$/).length, titles: of(BOOK).length, lessons: of(LESSON).length, lessonsNotOpened: lessonsSkipped, all: pages.size, outsideLinks: outside.size, seconds: Math.round(took / 1000) };
  await test.info().attach("crawl", { body: JSON.stringify(count, null, 1), contentType: "application/json" });
  console.log(`crawl: ${JSON.stringify(count)}`);
  // STATUS.md: 75 sciences, 195 stages and chapters, 1,331 references, of which those without a link have no page
  expect(count.sciences).toBeGreaterThanOrEqual(70);
  expect(count.stages).toBeGreaterThanOrEqual(190);
  expect(count.titles).toBeGreaterThanOrEqual(1000);
  expect(count.lessons).toBeGreaterThanOrEqual(SAMPLE_LESSONS / 5);
  for (const path of ["/", "/about", "/privacy", "/kitab", "/search", "/login"]) expect(pages.has(path), path).toBe(true);
});

test("every link inside the site answers, and none leads to a removed page", () => {
  const wrong = [...pages].filter(([path, p]) => p.status !== 200 && !(p.status === 307 && REDIRECTS[path]?.(p.location ?? "")))
    .map(([path, p]) => `${p.status} ${path} (linked from ${p.from})`);
  expect(wrong).toEqual([]);
  expect([...pages.keys()].filter((path) => GONE.test(path))).toEqual([]);
});

test("a link to a place on the home page finds that place", () => {
  const home = pages.get("/")!.html;
  const ids = new Set([...home.matchAll(/\sid="([^"]+)"/g)].map((x) => x[1]));
  const marks = new Set([...pages.values()].flatMap((p) => p.anchors.map((a) => a.href)).filter((h) => h.startsWith("/#")));
  expect(marks.size).toBeGreaterThan(5);
  expect([...marks].filter((h) => !ids.has(decodeURIComponent(h.slice(2))))).toEqual([]);
  // and the link that skips to the content finds it on every page
  expect([...pages].filter(([, p]) => p.status === 200 && !/\sid="main"/.test(p.html)).map(([path]) => path)).toEqual([]);
});

test("every page is Arabic, right to left, with one main heading and the site's name in its title", () => {
  const wrong: string[] = [];
  for (const [path, p] of pages) {
    if (p.status !== 200) continue;
    if (!/<html[^>]*\slang="ar"[^>]*\sdir="rtl"|<html[^>]*\sdir="rtl"[^>]*\slang="ar"/.test(p.html)) wrong.push(`${path}: not lang="ar" dir="rtl"`);
    const h1 = p.html.match(/<h1[\s>]/g)?.length ?? 0;
    if (h1 !== 1) wrong.push(`${path}: ${h1} h1`);
    const title = /<title>([^<]*)<\/title>/.exec(p.html)?.[1] ?? "";
    if (!title.endsWith(m.app.name) || !/[\u0621-\u064A]/.test(title)) wrong.push(`${path}: title «${title}»`);
    if (path !== "/" && title === m.app.name) wrong.push(`${path}: no title of its own`);
    if (!p.anchors.some((a) => a.href === "/privacy")) wrong.push(`${path}: no link to the privacy page`);
    if (/المساعد|اسأل المعل|لا يقدّم فتاوى/.test(p.html)) wrong.push(`${path}: mentions the removed assistant`);
  }
  expect(wrong).toEqual([]);
});

test("a science's page lists titles only: no outside link, and a mark only beside a title without a link", () => {
  const wrong: string[] = [];
  let bare = 0;
  let opening = 0;
  for (const [path, p] of of(SCIENCE)) {
    if (p.anchors.some((a) => /^https?:/i.test(a.href) || a.target)) wrong.push(`${path}: an outside link or a new tab`);
    // one row of the list: from its icon to the end of the list item
    const stage = p.html.slice(p.html.indexOf('aria-labelledby="stage"'));
    for (const row of stage.split('<li class="flex flex-wrap items-start').slice(1)) {
      // a row ends after the small box that holds its mark, when it has one
      const li = row.slice(0, row.indexOf("</li>", row.indexOf('<div class="flex shrink-0 items-center')));
      const opens = /<a\s[^>]*href="\/learn\//.test(li);
      const marked = /aria-pressed=/.test(li);
      const says = li.includes(m.item.noLink);
      if (opens) opening++;
      else bare++;
      if (opens && (marked || says)) wrong.push(`${path}: a mark or «no link» beside a title that opens`);
      if (!opens && !(marked && says)) wrong.push(`${path}: a title without a link has no mark or no note`);
    }
  }
  expect(wrong).toEqual([]);
  // STATUS.md says how many references have no link; the number falls as links are found, so only "some" is asked for here
  expect(bare).toBeGreaterThan(0);
  expect(opening).toBeGreaterThan(1000);
});

test("the author's texts are open on every science's page and closed on the home page", () => {
  const home = pages.get("/")!.html;
  expect(home.match(/<details/g)?.length ?? 0).toBeGreaterThan(1);
  expect(home).not.toMatch(/<details[^>]*\sopen/);
  const wrong: string[] = [];
  let texts = 0;
  for (const [path, p] of of(SCIENCE)) {
    const all = p.html.match(/<details[^>]*>/g) ?? [];
    texts += all.length;
    if (all.some((d) => !/\sopen/.test(d))) wrong.push(`${path}: a closed text`);
    // STATUS.md: every stage has the author's own text
    if (/\?stage=/.test(path) && !p.html.slice(p.html.indexOf('aria-labelledby="stage"')).includes(m.science.authorNote)) wrong.push(`${path}: no author's text`);
  }
  expect(wrong).toEqual([]);
  expect(texts).toBeGreaterThan(190);
});

test("every title's page offers its links, or says that it has none yet", () => {
  const wrong: string[] = [];
  for (const [path, p] of of(BOOK)) {
    if (p.status !== 200) continue;
    const out = p.anchors.filter((a) => /^https?:/i.test(a.href));
    // tests/e2e/prepare.ts gives one book a text to read inside the app; the Internet Archive's reader is a frame
    const reads = path.startsWith(`/learn/book/${process.env.E2E_BOOK}`) || p.html.includes("<iframe");
    if (!out.length && !p.html.includes(m.item.noLink) && !reads) wrong.push(`${path}: neither a link nor «${m.item.noLink}»`);
    if (out.length && p.html.includes(`<p class="text-soft">${m.item.noLink}</p>`)) wrong.push(`${path}: links and «no link» together`);
    if (!/<a\s[^>]*data-up/.test(p.html)) wrong.push(`${path}: no link up to its stage`);
  }
  expect(wrong).toEqual([]);
});

test("every outside link is a whole http or https address, opens in a new tab without handing the page over, and is no test address", () => {
  expect(outside.size).toBeGreaterThan(1000);
  const wrong: string[] = [];
  for (const [href, uses] of outside) {
    const where = `${href} (on ${uses[0].from})`;
    let u: URL;
    try {
      u = new URL(href);
    } catch {
      wrong.push(`not an address: ${where}`);
      continue;
    }
    if (!/^https?:$/.test(u.protocol)) wrong.push(`not http: ${where}`);
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)) wrong.push(`no real host: ${where}`);
    if (/\s|[<>"{}|\\^`]/.test(href)) wrong.push(`a space or a forbidden letter: ${where}`);
    if (u.username || u.password) wrong.push(`carries a name or a password: ${where}`);
    if (/(^|\.)(localhost|vercel\.app|supabase\.co|example\.(com|org))$|^127\.|^10\.|^192\.168\./i.test(u.hostname)) wrong.push(`a test, preview or private address: ${where}`);
    for (const { from, a } of uses) {
      // the one link that is meant to stay in the tab: the source book's file, which the browser saves
      const saved = from === "/kitab" && /^https:\/\/drive\.google\.com\/uc\?export=download&id=/.test(href);
      if (saved ? a.target !== null : a.target !== "_blank" || !/\bnoopener\b/.test(a.rel ?? "")) wrong.push(`target="${a.target}" rel="${a.rel}": ${href} (on ${from})`);
    }
  }
  expect(wrong).toEqual([]);
});

test("outside links stay on the pages meant for them", () => {
  const withOutside = new Set([...outside.values()].flat().map((u) => u.from));
  const elsewhere = [...withOutside].filter((path) => !BOOK.test(path) && !LESSON.test(path) && path !== "/kitab");
  expect(elsewhere).toEqual([]);
  // YouTube is the only place a lesson's page leads out to, and only when its video cannot be shown inside
  const fromLessons = [...outside].filter(([, uses]) => uses.some((u) => LESSON.test(u.from))).map(([href]) => href);
  expect(fromLessons.filter((href) => !/^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(href))).toEqual([]);
});
