/**
 * Every kind of page, opened at each size of playwright.config.ts: a 360px phone, an iPhone and a 1280px computer.
 * Nothing here compares pictures: each check measures the page, so it stays true when colours or spacing change.
 */
import { expect, test, type Page } from "@playwright/test";
import { audit, axe, lessonPath, m, mail, SLUG, tabThrough, UP, watch } from "./helpers";

type Kind = {
  name: string;
  /** where it is; a function when the address has to be asked for first */
  path: string | ((page: Page) => Promise<string>);
  status?: number;
  /** the page's own title, before « – معارج العلوم»; null for the pages that carry the site's name alone */
  title: string | RegExp | null;
  /** something only this page shows, so that a blank or wrong page cannot pass */
  shows: (page: Page) => ReturnType<Page["locator"]>;
  /** where the address ends up, when it is not where it began */
  lands?: RegExp;
};

const main = (page: Page) => page.locator("main");
const KINDS: Kind[] = [
  { name: "home", path: "/", title: null, shows: (p) => main(p).locator(`a[href="/science/${SLUG.science}"]`) },
  { name: "a science", path: `/science/${SLUG.science}`, title: "النحو", shows: (p) => p.getByRole("navigation", { name: m.science.path }) },
  { name: "a stage", path: `/science/${SLUG.science}?stage=2`, title: "النحو", shows: (p) => p.locator('a[aria-current="step"][href$="stage=2"]') },
  { name: "a stage with a title without a link", path: `/science/${SLUG.scienceWithBareTitle}?stage=1`, title: "الصرف", shows: (p) => main(p).getByText(m.item.noLink).first() },
  { name: "a video lesson", path: (p) => lessonPath(p.request), title: /المدخل إلى اللغة العربية/, shows: (p) => p.getByRole("button", { name: m.lesson.finish }) },
  { name: "a series of sound lessons", path: `/learn/book/${SLUG.sound}`, title: /الفواكه الجنية/, shows: (p) => p.getByRole("region", { name: m.item.openAudio }) },
  { name: "a book with one file", path: `/learn/book/${SLUG.oneFile}`, title: /./, shows: (p) => main(p).getByRole("link", { name: new RegExp(`^${m.item.openBook}`) }) },
  { name: "a book in several volumes", path: `/learn/book/${SLUG.volumes}`, title: "مجموع الفتاوى", shows: (p) => p.getByRole("region", { name: m.item.openBook }) },
  { name: "a title without a link", path: `/learn/book/${SLUG.bare}`, title: "الأساس في الصرف", shows: (p) => main(p).getByText(m.item.noLink) },
  { name: "a book read inside the app", path: `/learn/book/${SLUG.hosted}`, title: /التحفة السنية/, shows: (p) => p.getByText("نص تجريبي في الصفحة 1 عن") },
  { name: "the source book", path: "/kitab", title: m.pages.kitab.nav, shows: (p) => p.getByRole("img", { name: m.pages.kitab.cover }) },
  { name: "privacy", path: "/privacy", title: m.pages.privacy.title, shows: (p) => p.getByRole("button", { name: m.pages.privacy.report }) },
  { name: "about", path: "/about", title: m.pages.about.title, shows: (p) => main(p).getByText(m.pages.about.body[0]) },
  { name: "login", path: "/login", title: m.login.title, shows: (p) => p.getByRole("link", { name: m.login.google }) },
  { name: "the account, for a guest", path: "/account", title: m.login.title, lands: /\/login\?next=(\/|%2F)account$/, shows: (p) => p.getByRole("link", { name: m.login.google }) },
  { name: "search, before a word", path: "/search", title: m.search.title, shows: (p) => p.getByRole("search") },
  { name: "search, with results", path: `/search?q=${encodeURIComponent("الآجرومية")}`, title: m.search.title, shows: (p) => main(p).locator(`a[href="/learn/book/${SLUG.linked}"]`) },
  { name: "search, with nothing found", path: `/search?q=${encodeURIComponent("قققق")}`, title: m.search.title, shows: (p) => main(p).getByText("قققق") },
  { name: "an address that does not exist", path: "/no-such-page", status: 404, title: null, shows: (p) => p.getByRole("link", { name: m.common.backHome }) },
  { name: "a book that does not exist", path: "/learn/book/no-such-book", status: 404, title: null, shows: (p) => p.getByRole("link", { name: m.common.backHome }) },
];

/** Everything that holds for any page of the app, whoever looks at it. */
async function check(page: Page, o: { touch: boolean; title: Kind["title"]; own?: string }) {
  const title = await page.title();
  expect.soft(title, "the tab's title is Arabic").toMatch(/[\u0621-\u064A]/);
  expect.soft(title.endsWith(m.app.name), `the tab's title «${title}» ends with the site's name`).toBe(true);
  if (o.title === null) expect.soft(title).toBe(m.app.name);
  else {
    expect.soft(title).toContain(` – ${m.app.name}`);
    const own = title.slice(0, -` – ${m.app.name}`.length);
    if (typeof o.title === "string") expect.soft(own).toBe(o.title);
    else expect.soft(own).toMatch(o.title);
  }
  expect.soft(await audit(page, { touch: o.touch }), "design").toEqual([]);
  expect.soft(await axe(page), "accessibility (serious and critical only)").toEqual([]);
  // the rules of CLAUDE.md that can be seen on any page
  const privacy = page.locator("footer").getByRole("link", { name: m.footer.privacy, exact: true });
  await expect.soft(privacy).toHaveAttribute("href", "/privacy");
  await expect.soft(privacy).toBeVisible();
  const text = await page.locator("body").innerText();
  expect.soft(text, "the removed assistant").not.toMatch(/المساعد|اسأل المعل|لا يقدّم فتاوى/);
  for (const gone of ["/dashboard", "/admin", "/notes", "/sources", "/terms", "/assistant"]) await expect.soft(page.locator(`a[href^="${gone}"]`), gone).toHaveCount(0);
  await expect.soft(page.locator('a[href*="localhost"], a[href*="127.0.0.1"], a[href*="vercel.app"]'), "a link to a test or preview address").toHaveCount(0);
}

for (const kind of KINDS) {
  test(kind.name, async ({ page, hasTouch }) => {
    const seen = await watch(page, { allow: (url, status) => kind.status === 404 && new URL(url).pathname === kind.path && (status === 0 || status === 404) });
    const path = typeof kind.path === "string" ? kind.path : await kind.path(page);
    const answer = await page.goto(path);
    expect(answer?.status()).toBe(kind.status ?? 200);
    if (kind.lands) expect(page.url()).toMatch(kind.lands);
    await expect(kind.shows(page)).toBeVisible();
    await check(page, { touch: hasTouch, title: kind.title });
    if (!hasTouch) {
      // a keyboard starts at the "skip to content" link, and every stop after it can be seen
      const walk = await tabThrough(page, 14);
      expect.soft(walk.problems, "keyboard").toEqual([]);
      expect.soft(walk.seen).toBeGreaterThan(3);
    }
    // the page has finished loading what it wanted before the verdict
    await page.waitForLoadState("networkidle");
    expect(seen.problems(), "errors and failed requests").toEqual([]);
  });
}

test("the link above a title, up to its stage or field, is tall enough to tap", async ({ page, hasTouch }) => {
  test.skip(!hasTouch, "a size for fingers");
  test.fixme(!process.env.SHOW_KNOWN, "defect: this link is 32px tall (min-h-8 in components/book-view.tsx:26, lesson-view.tsx:86, science-board.tsx:31); everything else to tap is 44px");
  for (const path of [`/science/${SLUG.science}`, `/learn/book/${SLUG.volumes}`, await lessonPath(page.request)]) {
    await page.goto(path);
    const box = await page.locator(UP).first().boundingBox();
    expect.soft(box?.height, path).toBeGreaterThanOrEqual(40);
  }
});

test("the account and the first-login page, for a learner", async ({ page, hasTouch }, info) => {
  const seen = await watch(page);
  const email = mail("زائر كل الصفحات", info);
  // the first login shows the question for a name in place of every page
  await page.goto("/login?next=/account");
  await page.getByRole("link", { name: m.login.google }).click();
  await page.getByLabel("email").fill(email);
  await page.getByRole("button", { name: "choose" }).click();
  await page.waitForURL("**/account");
  await expect(page.getByRole("heading", { level: 1, name: m.login.welcome })).toBeVisible();
  await expect(page.getByRole("heading", { name: m.account.title })).toHaveCount(0);
  await check(page, { touch: hasTouch, title: m.account.title });

  await page.getByLabel(m.login.name, { exact: true }).fill("زائر كل الصفحات");
  await page.getByRole("button", { name: m.login.enter }).click();
  await expect(page.getByRole("heading", { level: 1, name: m.account.title })).toBeVisible();
  await expect(page.getByLabel(m.account.name)).toHaveValue("زائر كل الصفحات");
  await check(page, { touch: hasTouch, title: m.account.title });

  // a learner's pages keep their design too: the header now carries the account
  for (const path of ["/", `/science/${SLUG.science}`, `/learn/book/${SLUG.volumes}`]) {
    await page.goto(path);
    await expect(page.locator('header a[href="/account"]')).toHaveAccessibleName("زائر كل الصفحات");
    expect.soft(await audit(page, { touch: hasTouch }), path).toEqual([]);
  }
  // a learner who is logged in has no use for the login page
  await page.goto("/login?next=/kitab");
  await expect(page).toHaveURL(/\/kitab$/);
  await page.waitForLoadState("networkidle");
  expect(seen.problems(), "errors and failed requests").toEqual([]);
});
