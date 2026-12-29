/**
 * What the app does, through a real browser, on a computer and on a phone (the projects desktop and phone):
 * browsing as a guest, search, accounts, marks and choices that belong to one learner, reports and the owner's bar.
 * Every account is made for one test in one project, so the tests can run in any order and at both sizes.
 */
import { expect, test, type Browser, type Locator, type Page, type TestInfo } from "@playwright/test";
import { arabic, fmt, lessonPath, login, m, mail, noOverflow, ownAddress, SLUG, watch } from "./helpers";

const BARE = "الأساس في الصرف";
/** the second address of ADMIN_EMAILS in playwright.config.ts */
const OWNER = "sahib@gmail.com";
const percent = new RegExp(m.home.percent.replace("{n}", "[٠-٩]+"));

let touch = false;
test.beforeEach(async ({ page, hasTouch }, info) => {
  touch = hasTouch;
  await ownAddress(page, info);
});

/** A finger on a phone, a mouse on a computer. */
const press = (_: Page, target: Locator) => (touch ? target.tap() : target.click());
/** Presses, and waits until the server has answered the save. */
async function save(page: Page, target: Locator) {
  const answered = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/progress" && r.request().method() === "POST");
  await press(page, target);
  expect((await answered).status()).toBe(200);
}
/** Another browser at the same size: another person, or the same one on another device. */
async function another(browser: Browser, info: TestInfo): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await ownAddress(page, info);
  return page;
}
const bareMark = (page: Page) => page.locator("main section").getByRole("button", { name: new RegExp(`: ${BARE}$`) });
const account = (page: Page) => page.locator('header a[href="/account"]');
const loginLink = (page: Page) => page.locator("header").getByRole("link", { name: m.nav.login }).filter({ visible: true });

test.describe("a guest", () => {
  test("goes from the home page to a science, a book and a lesson, without an account and without a request that fails", async ({ page }) => {
    const seen = await watch(page);
    const saves: string[] = [];
    page.on("request", (r) => r.method() === "POST" && saves.push(new URL(r.url()).pathname));

    await page.goto("/");
    await expect(loginLink(page)).toHaveCount(1);
    await expect(page.getByText(m.home.continue)).toHaveCount(0);
    await press(page, page.locator(`main a[href="/science/${SLUG.science}"]`));
    await expect(page.getByRole("heading", { level: 1, name: "النحو", exact: true })).toBeVisible();

    // the stages are a path: the second one opens in place
    const steps = page.getByRole("navigation", { name: m.science.path }).getByRole("link");
    await expect(steps.first()).toHaveAttribute("aria-current", "step");
    await press(page, steps.nth(1));
    await expect(page).toHaveURL(/\/science\/nahw\?stage=2$/);
    await expect(steps.nth(1)).toHaveAttribute("aria-current", "step");
    await press(page, steps.first());
    await expect(page).toHaveURL(/stage=1$/);

    // a book: its own page, which leads out to the file and up to the stage
    await press(page, page.locator(`main section a[href^="/learn/book/${SLUG.linked}?item="]`));
    await expect(page).toHaveURL(new RegExp(`/learn/book/${SLUG.linked}\\?item=\\d+$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("شرح الآجرومية");
    const file = page.locator("main").getByRole("link", { name: new RegExp(`^${m.item.openBook}`) });
    await expect(file).toHaveAttribute("href", /^https:\/\/.+\.pdf$/);
    await expect(file).toHaveAttribute("target", "_blank");
    await expect(file).toHaveAttribute("rel", /noopener/);
    await expect(file).toHaveAccessibleName(new RegExp(m.item.external));
    await press(page, page.locator("a[data-up]"));
    await expect(page).toHaveURL(/\/science\/nahw\?stage=1$/);

    // a lesson: the player, the list of the series, the next lesson and back
    await press(page, page.locator('main section a[href^="/learn/lesson/"]').first());
    await page.waitForURL("**/learn/lesson/*");
    await page.waitForFunction(() => "fake" in window);
    const first = page.url();
    const title = await page.getByRole("heading", { level: 1 }).innerText();
    await expect(page.getByRole("tabpanel").locator('a[aria-current="true"]')).toContainText(title);
    await expect(page.getByRole("link", { name: m.lesson.prev })).toHaveCount(0);
    await press(page, page.getByRole("link", { name: m.lesson.next }));
    await expect(page).not.toHaveURL(first);
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(title);
    await press(page, page.getByRole("link", { name: m.lesson.prev }));
    await expect(page).toHaveURL(first);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);

    // home remembers where the guest was, in this browser only
    await press(page, page.locator("header").first().getByRole("link", { name: m.app.name, exact: true }));
    const card = page.locator("main a", { hasText: m.home.continue });
    await expect(card).toContainText(title);
    await expect(card).toHaveAttribute("href", new URL(first).pathname);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("maarij.")).sort())).toEqual(["maarij.guest", "maarij.last"]);
    expect(saves, "a guest's work stays in the browser").toEqual([]);
    expect(seen.problems()).toEqual([]);
  });

  test("marks a title, and the mark stays in this browser only", async ({ page, browser }, info) => {
    await page.goto(`/science/${SLUG.scienceWithBareTitle}?stage=1`);
    await expect(bareMark(page)).toHaveAttribute("aria-pressed", "false");
    await expect(bareMark(page)).toHaveAccessibleName(`${m.item.markDone}: ${BARE}`);
    await press(page, bareMark(page));
    await expect(bareMark(page)).toHaveAttribute("aria-pressed", "true");
    await expect(bareMark(page)).toHaveAccessibleName(`${m.item.unmark}: ${BARE}`);
    await page.reload();
    await expect(bareMark(page)).toHaveAttribute("aria-pressed", "true");

    const other = await another(browser, info);
    await other.goto(`/science/${SLUG.scienceWithBareTitle}?stage=1`);
    await expect(bareMark(other)).toHaveAttribute("aria-pressed", "false");
    await other.context().close();

    await press(page, bareMark(page));
    await page.reload();
    await expect(bareMark(page)).toHaveAttribute("aria-pressed", "false");
  });

  test("is refused by the saving address, with or without real numbers, and nothing is stored", async ({ page, baseURL }) => {
    const origin = { origin: baseURL! };
    const entries = [
      { type: "lesson", id: 987654321, position: 1, watched: [[0, 1]], done: true, at: 1 },
      { type: "book", id: 987654321, last: 1, read: [[1, 2]], at: 1 },
      { type: "item", id: 987654321, done: true },
      { type: "enroll", id: 987654321 },
    ];
    const guest = await page.request.post("/api/progress", { data: { entries }, headers: origin });
    expect(guest.status()).toBe(401);
    expect(await guest.json()).toEqual({ error: "login" });
    // a request that does not say where it comes from is not from the site's own pages
    expect((await page.request.post("/api/progress", { data: { entries } })).status()).toBe(403);
    expect((await page.request.post("/api/progress", { data: { entries }, headers: { origin: "https://example.org" } })).status()).toBe(403);
    expect((await page.request.get("/api/progress")).status()).toBe(405);
    expect((await page.request.get("/api/reports")).status()).toBe(405);
  });
});

test.describe("search", () => {
  const hits = (page: Page) => page.locator("main section a").evaluateAll((all) => all.map((a) => a.getAttribute("href")).sort());
  const search = async (page: Page, words: string) => {
    await page.getByRole("searchbox").fill(words);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL((u) => u.pathname === "/search" && u.searchParams.get("q") === words);
    // spaces around the words are dropped
    await expect(page.getByRole("searchbox")).toHaveValue(words.trim());
  };

  test("finds a title however its letters are written, and opens it", async ({ page }) => {
    const seen = await watch(page);
    await page.goto("/");
    await press(page, page.locator("header").getByRole("link", { name: m.nav.search }));
    await expect(page.getByRole("heading", { level: 1, name: m.search.title })).toBeVisible();
    await expect(page.getByRole("searchbox")).toHaveAttribute("maxlength", "100");
    await expect(page.locator("main section")).toHaveCount(0);

    await search(page, "الآجرومية");
    const plain = await hits(page);
    expect(plain).toContain(`/learn/book/${SLUG.linked}`);
    await expect(page.getByRole("heading", { level: 2, name: m.search.books })).toBeVisible();
    // hamza, ta marbuta, vowel marks, the stretching line and «ال» make no difference
    for (const spelling of ["الاجروميه", "الأَجْرُومِيَّة", "الآجـــرومية", "آجرومية", "  الآجرومية  "]) {
      await search(page, spelling);
      expect(await hits(page), spelling).toEqual(plain);
    }
    // every word must be there, in any order; the author's name counts
    await search(page, "شرح الآجرومية");
    const two = await hits(page);
    expect(two.length).toBeGreaterThan(0);
    expect(two.length).toBeLessThan(plain.length);
    await search(page, "الاجروميه شرح");
    expect(await hits(page)).toEqual(two);
    await search(page, "الآجرومية عثيمين");
    expect(await hits(page)).toEqual([`/learn/book/${SLUG.linked}`]);

    await press(page, page.locator(`main a[href="/learn/book/${SLUG.linked}"]`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("شرح الآجرومية");
    expect(seen.problems()).toEqual([]);
  });

  test("leads to sciences, to lessons and to a title without a link, and says when it finds nothing", async ({ page }) => {
    await page.goto("/search");
    await search(page, "النحو");
    await expect(page.getByRole("heading", { level: 2, name: m.search.sciences })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: m.search.lessons })).toBeVisible();
    await expect(page.locator(`main a[href="/science/${SLUG.science}"]`)).toBeVisible();

    // a series opens at its first lesson; a series of sound files and a bare title open like a book
    await search(page, "مدخل إلى علم اللغة");
    await watch(page);
    await press(page, page.locator(`main a[href="/learn/series/${SLUG.series}"]`));
    await page.waitForURL("**/learn/lesson/*");
    await page.goto("/search");
    await search(page, BARE);
    await press(page, page.locator(`main a[href="/learn/book/${SLUG.bare}"]`));
    await expect(page.locator("main").getByText(m.item.noLink)).toBeVisible();

    await page.goto("/search");
    await search(page, "قققق");
    await expect(page.locator("main")).toContainText(fmt(m.search.none, { q: "قققق" }));
    // one letter is not a search
    await search(page, "ا");
    await expect(page.locator("main section")).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText(m.search.none.slice(0, 9));
    // what was typed is shown as text, whatever it is
    const typed = "<b>قققق</b><i onclick=x>";
    await search(page, typed);
    await expect(page.locator("main")).toContainText(fmt(m.search.none, { q: typed }));
    await expect(page.locator("main b, main i")).toHaveCount(0);
    await noOverflow(page);
  });
});

test.describe("an account", () => {
  test("is asked for only where it is needed, lasts across pages and tabs, and ends at sign-out", async ({ page, browser }, info) => {
    const seen = await watch(page);
    const email = mail("داخل وخارج", info);
    await page.goto("/account");
    await expect(page).toHaveURL(/\/login\?next=(\/|%2F)account$/);
    await login(page, email, "داخل وخارج", "/account");
    // the page that was asked for, not the home page
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByLabel(m.account.name)).toHaveValue("داخل وخارج");
    await expect(loginLink(page)).toHaveCount(0);

    await page.goto(`/science/${SLUG.science}`);
    await expect(account(page)).toHaveAccessibleName("داخل وخارج");
    const tab = await page.context().newPage();
    await tab.goto("/kitab");
    await expect(account(tab)).toHaveAccessibleName("داخل وخارج");
    await tab.close();
    const stranger = await another(browser, info);
    await stranger.goto("/kitab");
    await expect(loginLink(stranger)).toHaveCount(1);
    await expect(account(stranger)).toHaveCount(0);
    await stranger.context().close();

    await press(page, account(page));
    await press(page, page.getByRole("button", { name: m.nav.logout }));
    await expect(page).toHaveURL(/\/$/);
    await expect(loginLink(page)).toHaveCount(1);
    await page.goto("/account");
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("heading", { level: 1, name: m.login.title })).toBeVisible();

    // the same address is the same account: no name is asked for again
    await login(page, email, "داخل وخارج", `/science/${SLUG.science}?stage=2`);
    await expect(page).toHaveURL(/\/science\/nahw\?stage=2$/);
    await expect(page.getByRole("heading", { name: m.login.welcome })).toHaveCount(0);
    expect(seen.problems()).toEqual([]);
  });

  test("a failed login says so and leaves the visitor a guest", async ({ page }) => {
    // Google's answer without the question this browser asked
    await page.goto("/auth/callback?code=someone@gmail.com&state=made-up");
    await expect(page).toHaveURL(/\/login\?failed=1$/);
    await expect(page.getByRole("alert").filter({ hasText: m.login.failed })).toBeVisible();
    await expect(loginLink(page)).toHaveCount(1);
    await page.goto("/account");
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("a learner's work", () => {
  test("marks survive a reload, show on another device, belong to nobody else, and can be undone", async ({ page, browser }, info) => {
    await watch(page);
    const email = mail("صاحبة العلامات", info);
    await login(page, email, "صاحبة العلامات");

    // a title without a link is marked where it is listed
    await page.goto(`/science/${SLUG.scienceWithBareTitle}?stage=1`);
    await save(page, bareMark(page));
    await expect(bareMark(page)).toHaveAttribute("aria-pressed", "true");
    // a book is marked on its own page, opened from its place in the stage
    await page.goto(`/science/${SLUG.science}?stage=1`);
    await press(page, page.locator(`main section a[href^="/learn/book/${SLUG.linked}?item="]`));
    await page.waitForURL("**/learn/book/**");
    const book = page.url();
    await save(page, page.getByRole("button", { name: m.item.markRead }));
    const done = page.getByRole("button", { name: m.item.done, exact: true });
    await expect(done).toHaveAttribute("aria-pressed", "true");
    // a lesson is marked under its video
    const lesson = await lessonPath(page.request);
    await page.goto(lesson);
    await page.waitForFunction(() => "fake" in window);
    await save(page, page.getByRole("button", { name: m.lesson.finish }));
    await expect(page.getByRole("button", { name: m.lesson.finished })).toHaveAttribute("aria-pressed", "true");

    const sees = async (p: Page, mine: boolean) => {
      await p.goto(`/science/${SLUG.scienceWithBareTitle}?stage=1`);
      await expect(bareMark(p)).toHaveAttribute("aria-pressed", String(mine));
      await p.goto(book);
      await expect(p.getByRole("button", { name: mine ? m.item.done : m.item.markRead, exact: true })).toHaveAttribute("aria-pressed", String(mine));
      await p.goto(lesson);
      await expect(p.getByRole("button", { name: mine ? m.lesson.finished : m.lesson.finish })).toHaveAttribute("aria-pressed", String(mine));
      await p.goto("/");
      await expect(p.locator("main ul a").filter({ hasText: percent })).toHaveCount(mine ? 2 : 0);
    };
    // after a reload, from the server
    await sees(page, true);
    // the sciences whose book and lesson were opened are the learner's own now, each with how far they are
    for (const science of [SLUG.science, "tarikh-alnahw"]) await expect(page.locator(`main a[href="/science/${science}"]`)).toContainText(percent);

    const device = await another(browser, info);
    await watch(device);
    await login(device, email, "صاحبة العلامات");
    await sees(device, true);
    const stranger = await another(browser, info);
    await watch(stranger);
    await login(stranger, mail("غريب", info), "غريب");
    await sees(stranger, false);
    const guest = await another(browser, info);
    await watch(guest);
    await sees(guest, false);
    await Promise.all([stranger, guest].map((p) => p.context().close()));

    // taking the marks back, on the second device
    await device.goto(`/science/${SLUG.scienceWithBareTitle}?stage=1`);
    await save(device, bareMark(device));
    await device.goto(book);
    await save(device, device.getByRole("button", { name: m.item.done, exact: true }));
    await expect(device.getByRole("button", { name: m.item.markRead })).toHaveAttribute("aria-pressed", "false");
    await device.goto(lesson);
    await device.waitForFunction(() => "fake" in window);
    await save(device, device.getByRole("button", { name: m.lesson.finished }));
    await device.context().close();
    await sees(page, false);
  });

  test("a step that offers a choice keeps the one that was chosen, and lets it be changed or dropped", async ({ page, browser }, info) => {
    const email = mail("مختار", info);
    await login(page, email, "مختار");
    await page.goto(`/science/${SLUG.science}?stage=1`);
    const step = page.getByRole("group", { name: fmt(m.science.choose, { n: arabic(1), m: arabic(2) }) });
    const option = step.locator("> div > div");
    const on = (p: Page = page) => p.locator("main fieldset button[aria-pressed=true]");
    await expect(option).toHaveCount(2);
    await expect(step.getByRole("button", { name: m.science.pick })).toHaveCount(2);
    await expect(on()).toHaveCount(0);

    await save(page, option.nth(1).getByRole("button", { name: m.science.pick }));
    await expect(option.nth(1).getByRole("button", { name: m.science.picked })).toHaveAttribute("aria-pressed", "true");
    await expect(option.nth(0).getByRole("button", { name: m.science.pick })).toHaveAttribute("aria-pressed", "false");
    // one of two: choosing the other one replaces the first
    await save(page, option.nth(0).getByRole("button", { name: m.science.pick }));
    await expect(on()).toHaveCount(1);
    await expect(option.nth(0).getByRole("button", { name: m.science.picked })).toBeVisible();
    await page.reload();
    await expect(option.nth(0).getByRole("button", { name: m.science.picked })).toBeVisible();
    await expect(on()).toHaveCount(1);

    const device = await another(browser, info);
    await login(device, email, "مختار", `/science/${SLUG.science}?stage=1`);
    await expect(on(device)).toHaveCount(1);
    await device.context().close();
    const guest = await another(browser, info);
    await guest.goto(`/science/${SLUG.science}?stage=1`);
    await expect(guest.locator("main fieldset")).toHaveCount(1);
    await expect(on(guest)).toHaveCount(0);
    await guest.context().close();

    await save(page, option.nth(0).getByRole("button", { name: m.science.picked }));
    await expect(on()).toHaveCount(0);
    await page.reload();
    await expect(step.getByRole("button", { name: m.science.pick })).toHaveCount(2);
    await expect(on()).toHaveCount(0);

    // five alternatives are five options
    await page.goto("/science/irab-alquran");
    await expect(page.getByRole("group", { name: fmt(m.science.choose, { n: arabic(1), m: arabic(5) }) }).getByRole("button", { name: m.science.pick })).toHaveCount(5);
  });

  test("starting a science puts it among the learner's own, with how far they are", async ({ page }, info) => {
    await watch(page);
    await login(page, mail("مبتدئ", info), "مبتدئ");
    await page.goto("/");
    await expect(page.locator("main ul a").filter({ hasText: percent })).toHaveCount(0);
    await expect(page.getByText(m.home.continue)).toHaveCount(0);

    await page.goto("/science/tarikh-alnahw");
    const enrolled = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/progress" && (r.request().postData() ?? "").includes('"enroll"'));
    await press(page, page.getByRole("link", { name: m.science.start }));
    await page.waitForURL("**/learn/lesson/*");
    expect((await enrolled).status()).toBe(200);
    await page.waitForFunction(() => "fake" in window);
    const title = await page.getByRole("heading", { level: 1 }).innerText();
    await save(page, page.getByRole("button", { name: m.lesson.finish }));
    // the list of the series shows it as done
    await expect(page.getByRole("tabpanel").locator('a[aria-current="true"]').getByLabel(m.item.done)).toBeVisible();

    await page.goto("/");
    const mine = page.locator("main ul a").filter({ hasText: percent });
    await expect(mine).toHaveCount(1);
    await expect(mine).toHaveAttribute("href", "/science/tarikh-alnahw");
    await expect(page.locator("main a", { hasText: m.home.continue })).toContainText(title);
    await press(page, mine);
    await expect(page.getByRole("link", { name: m.science.continue })).toBeVisible();
    await expect(page.getByRole("link", { name: m.science.start })).toHaveCount(0);
    await expect(page.locator("main header")).toContainText(percent);
  });

  test("a title marked on a science's page shows as progress on the home page", async ({ page }, info) => {
    test.fixme(!process.env.SHOW_KNOWN, "possible defect: marking a title on a science's page does not put that science among the learner's own (components/science-board.tsx:38 enrols only from the start button), so the home page shows no progress for it");
    await login(page, mail("معلّم عنوان", info), "معلّم عنوان");
    await page.goto(`/science/${SLUG.scienceWithBareTitle}?stage=1`);
    await save(page, bareMark(page));
    await expect(page.locator("main header")).toContainText(percent);
    await page.goto("/");
    await expect(page.locator(`main a[href="/science/${SLUG.scienceWithBareTitle}"]`)).toContainText(percent);
  });

  test("what a guest marked and chose moves into the account at the first login, and leaves the browser", async ({ page, browser }, info) => {
    const email = mail("ضيف صار متعلمًا", info);
    await page.goto(`/science/${SLUG.scienceWithBareTitle}?stage=1`);
    await press(page, bareMark(page));
    await expect(bareMark(page)).toHaveAttribute("aria-pressed", "true");
    await page.goto(`/science/${SLUG.science}?stage=1`);
    await press(page, page.locator("main fieldset").getByRole("button", { name: m.science.pick }).first());
    await expect(page.locator("main fieldset button[aria-pressed=true]")).toHaveCount(1);

    const moved = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/progress" && (r.request().postData() ?? "").includes('"choice"'));
    await login(page, email, "ضيف صار متعلمًا", `/science/${SLUG.science}?stage=1`);
    expect((await moved).status()).toBe(200);
    await expect(page.locator("main fieldset button[aria-pressed=true]")).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("maarij.guest") ?? "{}").items ?? {})).toEqual({});

    // it is in the account now: another device has it
    const device = await another(browser, info);
    await login(device, email, "ضيف صار متعلمًا", `/science/${SLUG.scienceWithBareTitle}?stage=1`);
    await expect(bareMark(device)).toHaveAttribute("aria-pressed", "true");
    await device.goto(`/science/${SLUG.science}?stage=1`);
    await expect(device.locator("main fieldset button[aria-pressed=true]")).toHaveCount(1);
    await device.context().close();

    // and whoever uses this browser after the learner signs out starts empty
    await page.goto("/account");
    await press(page, page.getByRole("button", { name: m.nav.logout }));
    await expect(loginLink(page)).toHaveCount(1);
    await page.goto(`/science/${SLUG.scienceWithBareTitle}?stage=1`);
    await expect(bareMark(page)).toHaveAttribute("aria-pressed", "false");
  });

  test("numbers that do not exist are not saved, and a body that is not a list of saves is refused", async ({ page, baseURL }, info) => {
    await login(page, mail("مرسل أرقام", info), "مرسل أرقام");
    const send = (data: unknown) => page.request.post("/api/progress", { data, headers: { origin: baseURL! } });
    const made = await send({ entries: [
      { type: "lesson", id: 987654321, position: 5, watched: [[0, 5]], done: true, at: Date.now() },
      { type: "book", id: 987654321, last: 2, read: [[1, 3]], at: Date.now() },
    ] });
    expect(made.status()).toBe(200);
    expect(await made.json()).toEqual({ saved: 0 });
    for (const bad of [{}, { entries: [] }, { entries: [{ type: "lesson", id: -1 }] }, { entries: [{ type: "grade", id: 1 }] }, { entries: "all" }])
      expect((await send(bad)).status(), JSON.stringify(bad)).toBe(400);
    expect((await page.request.post("/api/progress", { data: "{", headers: { origin: baseURL!, "content-type": "application/json" } })).status()).toBe(400);
    await page.goto("/");
    await expect(page.locator("main ul a").filter({ hasText: percent })).toHaveCount(0);
    await expect(page.getByText(m.home.continue)).toHaveCount(0);
  });

  test("pages made for one learner are never handed to another from the server's memory", async ({ page, browser }, info) => {
    const name = `ذاكرة ${info.project.name}`;
    await login(page, mail(name, info), name);
    await page.goto(`/science/${SLUG.scienceWithBareTitle}?stage=1`);
    await save(page, bareMark(page));
    const lesson = await lessonPath(page.request);
    const paths = ["/", `/science/${SLUG.scienceWithBareTitle}?stage=1`, `/learn/book/${SLUG.linked}`, lesson, "/search?q=%D8%A7%D9%84%D8%B5%D8%B1%D9%81", "/kitab", "/login"];
    const stranger = await another(browser, info);
    await login(stranger, mail("ذاكرة أخرى", info), "قارئ آخر");
    const guest = await another(browser, info);

    // the same pages, asked for one right after the other, well inside the minute that content is kept
    for (const path of paths) {
      const [mine, theirs, nobodys] = await Promise.all([page, stranger, guest].map((p) => p.request.get(path)));
      const [a, b, c] = await Promise.all([mine, theirs, nobodys].map((r) => r.text()));
      if (path !== "/login") expect(a, path).toContain(name);
      for (const [who, html] of [["another learner", b], ["a guest", c]] as const) {
        expect(html.includes(name), `${path}: ${who} is shown the first learner's name`).toBe(false);
        expect(html, `${path}: ${who} is shown a mark`).not.toMatch(/aria-pressed="true"/);
        expect(html, path).not.toMatch(percent);
      }
      if (path !== "/login") expect(b, path).toContain("قارئ آخر");
      expect(c, path).not.toContain("قارئ آخر");
      // nothing between the server and the browser may keep a learner's page for somebody else
      for (const r of [mine, theirs, nobodys]) expect(r.headers()["cache-control"] ?? "", path).not.toMatch(/public|s-maxage/);
    }
    const marked = await (await page.request.get(paths[1])).text();
    expect(marked).toMatch(/aria-pressed="true"/);
    await Promise.all([stranger, guest].map((p) => p.context().close()));
  });
});

test.describe("reporting a mistake", () => {
  const dialog = (page: Page, name: string = m.report.title) => page.getByRole("dialog", { name });
  const sent = (page: Page) => page.waitForResponse((r) => new URL(r.url()).pathname === "/api/reports");

  test("wants some words where there is no kind to choose, thanks the sender, and starts clean the next time", async ({ page }) => {
    const seen = await watch(page);
    const asked: string[] = [];
    page.on("request", (r) => new URL(r.url()).pathname === "/api/reports" && asked.push(r.postData() ?? ""));
    await page.goto("/privacy");
    await press(page, page.getByRole("button", { name: m.pages.privacy.report }));
    const box = dialog(page, m.pages.privacy.report);
    await expect(box).toBeVisible();
    await expect(box.getByLabel(m.report.kind)).toHaveCount(0);
    const words = box.getByLabel(m.report.body);
    await expect(words).toHaveAttribute("required", "");
    await expect(words).toHaveAttribute("maxlength", "2000");

    // nothing written: nothing is sent, and the browser points at the empty field
    await press(page, box.getByRole("button", { name: m.report.send }));
    expect(await words.evaluate((el: HTMLTextAreaElement) => el.validity.valueMissing)).toBe(true);
    await expect(box.getByRole("status")).toHaveCount(0);
    expect(asked).toEqual([]);

    await words.fill("سؤال تجريبي عن الخصوصية");
    const answer = sent(page);
    await press(page, box.getByRole("button", { name: m.report.send }));
    expect((await answer).ok()).toBe(true);
    await expect(box.getByRole("status")).toHaveText(m.report.sent);
    await expect(box.getByRole("button", { name: m.report.send })).toHaveCount(0);
    expect(JSON.parse(asked[0])).toEqual({ kind: "other", body: "سؤال تجريبي عن الخصوصية" });

    await press(page, box.getByRole("button", { name: m.common.close }));
    await expect(box).toHaveCount(0);
    await press(page, page.getByRole("button", { name: m.pages.privacy.report }));
    await expect(box.getByLabel(m.report.body)).toHaveValue("");
    await expect(box.getByRole("status")).toHaveCount(0);
    expect(seen.problems()).toEqual([]);
  });

  test("offers the kinds that fit a book and a lesson, and says so when the report could not be sent", async ({ page }) => {
    await watch(page);
    const kinds = (box: Locator) => box.getByLabel(m.report.kind).locator("option").allInnerTexts();
    await page.goto(`/learn/book/${SLUG.volumes}`);
    await press(page, page.getByRole("button", { name: m.lesson.report }));
    expect(await kinds(dialog(page))).toEqual([m.report.rights, m.report.text_error, m.report.other]);
    // with a kind chosen, words are welcome but not demanded
    await expect(dialog(page).getByLabel(m.report.body)).not.toHaveAttribute("required", "");

    // the server refuses, for whatever reason: the learner is told, keeps the words, and can try again
    await page.route("**/api/reports", (r) => r.fulfill({ status: 429, json: { error: "slow_down" } }), { times: 1 });
    await dialog(page).getByLabel(m.report.kind).selectOption({ label: m.report.text_error });
    await dialog(page).getByLabel(m.report.body).fill("بلاغ تجريبي يعاد إرساله");
    await press(page, dialog(page).getByRole("button", { name: m.report.send }));
    await expect(dialog(page).getByRole("alert")).toHaveText(m.report.failed);
    await expect(dialog(page).getByLabel(m.report.body)).toHaveValue("بلاغ تجريبي يعاد إرساله");
    const answer = sent(page);
    await press(page, dialog(page).getByRole("button", { name: m.report.send }));
    expect((await answer).ok()).toBe(true);
    await expect(dialog(page).getByRole("status")).toHaveText(m.report.sent);
    await page.keyboard.press("Escape");

    await page.goto(await lessonPath(page.request));
    await press(page, page.getByRole("button", { name: m.lesson.report }));
    expect(await kinds(dialog(page))).toEqual([m.report.broken_video, m.report.text_error, m.report.rights, m.report.other]);
  });

  test("a report about something that does not exist is refused, and never reaches the owner", async ({ page, browser, baseURL }, info) => {
    const body = `بلاغ عن شيء غير موجود ${info.project.name}`;
    const send = (data: unknown) => page.request.post("/api/reports", { data, headers: { origin: baseURL! } });
    for (const made of [{ kind: "text_error", resourceId: 987654321, body }, { kind: "broken_video", lessonId: 987654321, body }, { kind: "praise", body }, { kind: "other", resourceId: "1; drop table reports", body }]) {
      const r = await send(made);
      expect(r.status(), JSON.stringify(made)).toBeGreaterThanOrEqual(400);
      expect(r.status(), JSON.stringify(made)).toBeLessThan(500);
    }
    expect((await page.request.post("/api/reports", { data: { kind: "other", body }, headers: { origin: "https://example.org" } })).status()).toBe(403);

    const owner = await another(browser, info);
    await login(owner, OWNER, "صاحب الموقع");
    await expect(owner.locator("body")).not.toContainText(body);
    await owner.context().close();
  });

  test("the owner alone sees the bar of reports, on every page; «تم» closes one, and the bar says when none is left", async ({ page, browser }, info) => {
    const body = `بلاغ <b>تجريبي</b> للشريط ${info.project.name}`;
    // the list is hidden while the bar is closed, so it is found by its mark-up, not by what a reader sees
    const bar = (p: Page) => p.locator(`details:has(ul[aria-label="${m.reports.list}"])`);
    const count = async (p: Page) => Number((await bar(p).locator("summary").innerText()).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).match(/\((\d+)\)/)![1]);
    const noBar = async (p: Page) => {
      await expect(bar(p)).toHaveCount(0);
      await expect(p.locator("body")).not.toContainText(m.reports.none);
      await expect(p.locator("body")).not.toContainText(body);
    };

    // a learner who is not the owner sends it
    await login(page, mail("مبلّغ", info), "مبلّغ", `/learn/book/${SLUG.volumes}`);
    await press(page, page.getByRole("button", { name: m.lesson.report }));
    const box = page.getByRole("dialog", { name: m.report.title });
    await box.getByLabel(m.report.kind).selectOption("text_error");
    await box.getByLabel(m.report.body).fill(body);
    const answer = sent(page);
    await press(page, box.getByRole("button", { name: m.report.send }));
    expect((await answer).ok()).toBe(true);
    await page.reload();
    await noBar(page);
    const guest = await another(browser, info);
    await guest.goto("/");
    await noBar(guest);
    await guest.context().close();

    const owner = await another(browser, info);
    await login(owner, OWNER, "صاحب الموقع");
    for (const path of ["/kitab", `/science/${SLUG.science}`, "/account"]) {
      await owner.goto(path);
      await expect(bar(owner).locator("summary")).toBeVisible();
    }
    // closed until it is pressed, so that it never covers the page
    await expect(bar(owner)).not.toHaveAttribute("open", "");
    const before = await count(owner);
    await press(owner, bar(owner).locator("summary"));
    const mine = bar(owner).getByRole("listitem").filter({ hasText: body });
    await expect(mine).toHaveCount(1);
    await expect(mine).toContainText(m.report.text_error);
    await expect(mine.getByRole("link")).toHaveAttribute("href", `/learn/book/${SLUG.volumes}`);
    // what a learner wrote is shown as text
    await expect(mine.locator("b")).toHaveCount(0);
    await noOverflow(owner);

    await press(owner, mine.getByRole("button", { name: m.reports.done }));
    await expect(mine).toHaveCount(0);
    if (before > 1) expect(await count(owner)).toBe(before - 1);
    // the reports that other tests left are closed one by one, until the bar has nothing to show
    for (let left = before - 1; left > 0; left--) {
      await owner.goto("/kitab");
      await press(owner, bar(owner).locator("summary"));
      await press(owner, bar(owner).getByRole("button", { name: m.reports.done }).first());
      if (left > 1) await expect.poll(() => count(owner)).toBe(left - 1);
    }
    await expect(bar(owner)).toHaveCount(0);
    await expect(owner.locator("body")).toContainText(m.reports.none);
    await owner.reload();
    await expect(owner.locator("body")).toContainText(m.reports.none);
    await owner.context().close();
    // closing it changed nothing for the learner
    await page.reload();
    await noBar(page);
  });
});

test.describe("a book's file on an iPhone", () => {
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
  const open = async (browser: Browser, o: { userAgent?: string; standalone: boolean }) => {
    const page = await (await browser.newContext({ ...(o.userAgent && { userAgent: o.userAgent }), viewport: { width: 390, height: 664 }, hasTouch: true })).newPage();
    if (o.standalone) await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
    return page;
  };

  test("from the home screen, only a file that must be downloaded goes to Safari: volumes in PDF and sound lessons stay plain links", async ({ browser }) => {
    const app = await open(browser, { userAgent: IPHONE, standalone: true });
    for (const [slug, region, file] of [[SLUG.volumes, m.item.openBook, /^https:\/\/.+\.pdf$/], [SLUG.sound, m.item.openAudio, /^https:\/\/.+\.(mp3|m4a|ogg)$/i]] as const) {
      await app.goto(`/learn/book/${slug}`);
      const links = app.getByRole("region", { name: region }).getByRole("link");
      expect(await links.count()).toBeGreaterThan(5);
      for (const a of await links.all()) {
        await expect(a).toHaveAttribute("href", file);
        await expect(a).toHaveAttribute("target", "_blank");
      }
    }
    // how to keep a PDF is explained there, and only there
    await app.goto(`/learn/book/${SLUG.volumes}`);
    await expect(app.getByText(m.iphone.save)).toBeVisible();
    await app.goto(`/learn/book/${SLUG.sound}`);
    await expect(app.getByText(m.iphone.save)).toHaveCount(0);
    await noOverflow(app);
    await app.context().close();
  });

  test("Safari on an iPhone, an Android home-screen app and a computer keep the plain link and see no hint", async ({ browser }) => {
    const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
    for (const who of [{ userAgent: IPHONE, standalone: false }, { userAgent: ANDROID, standalone: true }, { standalone: true }]) {
      const page = await open(browser, who);
      await page.goto("/learn/book/adab-albhth-walmnazra");
      const file = page.locator("main").getByRole("link", { name: new RegExp(`^${m.item.openBook}`) });
      await expect(file).toHaveAttribute("href", /^https:\/\/saaid\.org\//);
      await expect(file).toHaveAttribute("target", "_blank");
      await page.goto(`/learn/book/${SLUG.volumes}`);
      await expect(page.getByRole("region", { name: m.item.openBook }).getByRole("link").first()).toHaveAttribute("href", /^https:\/\/.+\.pdf$/);
      await expect(page.getByText(m.iphone.save)).toHaveCount(0);
      await page.context().close();
    }
  });
});
