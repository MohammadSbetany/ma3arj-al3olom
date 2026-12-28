import { expect, test, type Page } from "@playwright/test";
import { fakeYouTube, time, yt } from "./youtube";

const BOOK = process.env.E2E_BOOK!;

/** Through the Google button. A name is asked for at the first login only; later the account has the one it kept. */
async function login(page: Page, name: string, kept?: string) {
  await page.goto("/login");
  await page.getByRole("link", { name: "الدخول بحساب Google" }).click();
  await page.getByLabel("email").fill(`${Buffer.from(name).toString("hex")}@gmail.com`);
  await page.getByRole("button", { name: "choose" }).click();
  await page.waitForURL((u) => u.pathname === "/" && u.port !== process.env.FAKE_PORT);
  if (!kept) {
    await page.getByLabel("الاسم").fill(name);
    await page.getByRole("button", { name: "متابعة" }).click();
  }
  await expect(page.getByRole("heading", { name: "مرحبًا بك" })).toHaveCount(0);
  await expect(page.locator("header").getByText(kept ?? name)).toBeVisible();
}
async function firstLesson(page: Page) {
  await page.goto("/science/tarikh-alnahw");
  await page.getByRole("link", { name: /ابدأ التعلم|تابع التعلم/ }).click();
  await page.waitForURL("**/learn/lesson/*");
  await page.waitForFunction(() => "fake" in window);
}

test("a guest's place is kept, skipping does not finish a lesson, and signing up keeps the work", async ({ page }) => {
  await fakeYouTube(page);
  await firstLesson(page);
  await yt(page, "play");
  await page.waitForTimeout(7000);
  await yt(page, "end");
  await page.waitForTimeout(2500);
  await yt(page, "pause");
  await expect(page.getByText("أُنجز هذا الدرس")).toHaveCount(0);
  await yt(page, "play");
  await page.evaluate(() => (window as unknown as { fake: { t: number } }).fake.t = 42);
  await yt(page, "pause");
  const url = page.url();
  await page.goto("/");
  await expect(page.getByText("تابع من حيث توقفت")).toBeVisible();
  await page.goto(url);
  await page.waitForFunction(() => "fake" in window);
  expect(Math.abs((await time(page)) - 42)).toBeLessThan(15);

  await login(page, "ضيف سابق");
  await page.waitForTimeout(1500);
  await page.goto(url);
  await page.waitForFunction(() => "fake" in window);
  expect(Math.abs((await time(page)) - 42)).toBeLessThan(15);
  await page.goto("/");
  await expect(page.getByText("تابع من حيث توقفت")).toBeVisible();
});

test("transcript follows the video, seeks and searches", async ({ page }) => {
  await fakeYouTube(page);
  await login(page, "طالب أول");
  await firstLesson(page);
  await page.getByRole("tab", { name: "التفريغ" }).click();
  await expect(page.getByText("تفريغ آلي قد يحوي أخطاء.")).toBeVisible();
  await page.getByRole("button", { name: /سطر تجريبي رقم 12$/ }).click();
  expect(Math.round(await time(page))).toBeGreaterThanOrEqual(120);
  await expect(page.locator("[data-i='12']")).toHaveAttribute("aria-current", "true");
  await page.getByPlaceholder("ابحث في التفريغ").fill("رقم 17");
  await expect(page.locator("[data-i]")).toHaveCount(1);
});

test("a video that cannot be embedded shows the way to YouTube", async ({ page }) => {
  await fakeYouTube(page, { error: 150 });
  await firstLesson(page);
  await expect(page.getByText("تعذّر تشغيل هذا المقطع داخل التطبيق")).toBeVisible();
  await expect(page.getByRole("link", { name: "فتحه في يوتيوب" })).toBeVisible();
});

test("reader: contents, printed page, search, resume", async ({ page }) => {
  await login(page, "قارئ");
  await page.goto(`/learn/book/${BOOK}`);
  await expect(page.getByText("نص تجريبي في الصفحة 1 عن")).toBeVisible();
  await page.getByPlaceholder("اذهب إلى صفحة").fill("١٠٥");
  await page.getByRole("button", { name: "اذهب", exact: true }).click();
  await expect(page.getByText("نص تجريبي في الصفحة 5 عن")).toBeVisible();
  await page.getByRole("button", { name: "الفهرس" }).click();
  await page.getByPlaceholder("ابحث في الكتاب").fill("الصفحه 9");
  await page.getByRole("dialog").getByRole("button", { name: /الصفحة 9/ }).click();
  await expect(page.getByText("نص تجريبي في الصفحة 9 عن")).toBeVisible();
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByText("نص تجريبي في الصفحة 9 عن")).toBeVisible();
});

test("text without a hosting right is unreachable", async ({ request }) => {
  for (const p of ["pages", "search?q=ab", "pdf"]) expect((await request.get(`/api/books/shrh-alajrwmya/${p}`)).status(), p).toBe(404);
  expect((await request.post("/api/progress", { data: { entries: [] }, headers: { origin: "https://evil.example" } })).status()).toBe(403);
});

test("the removed pages are gone, and nothing links to them", async ({ page }) => {
  await login(page, "متعلم عادي");
  await expect(page.locator("header nav")).toHaveCount(0);
  await page.goto("/science/nahw");
  await page.locator("header").getByRole("link", { name: "معارج العلوم", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/");
  for (const p of ["/dashboard", "/notes", "/assistant", "/admin", "/admin/content", "/api/notes", "/api/conversations", "/api/ask", "/api/feedback", "/api/account/export", "/privacy", "/terms", "/sources"])
    expect((await page.request.get(p)).status(), p).toBe(404);
});

test("the account page changes the name, signs out and deletes the account", async ({ page }) => {
  await login(page, "صاحب حساب");
  await page.goto("/account");
  await page.getByLabel("الاسم الظاهر").fill("اسم جديد");
  await page.getByRole("button", { name: "حفظ" }).click();
  await expect(page.locator("header").getByText("اسم جديد")).toBeVisible();
  await expect(page.getByText("تنزيل بياناتي")).toHaveCount(0);
  await page.getByRole("button", { name: "خروج" }).click();
  await expect(page.locator("header").getByRole("link", { name: "دخول" })).toBeVisible();
  await login(page, "صاحب حساب", "اسم جديد");
  await page.goto("/account");
  await page.getByLabel("اكتب «حذف» للتأكيد").fill("حذف");
  await page.getByRole("button", { name: "حذف الحساب وكل بياناته" }).click();
  await expect(page.locator("header").getByRole("link", { name: "دخول" })).toBeVisible();
});

for (const who of ["guest", "learner"] as const)
  test(`a finished lesson can be unmarked and stays unmarked (${who})`, async ({ page }) => {
    await fakeYouTube(page);
    if (who === "learner") await login(page, "متراجع");
    await firstLesson(page);
    const url = page.url();
    await page.getByRole("button", { name: "أنهيت الدرس" }).click();
    const done = page.getByRole("button", { name: "أُنجز هذا الدرس" });
    await expect(done).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(500);
    await page.goto(url);
    await done.click();
    await expect(page.getByRole("button", { name: "أنهيت الدرس" })).toBeVisible();
    await page.waitForTimeout(500);
    await page.goto(url);
    await page.waitForFunction(() => "fake" in window);
    await expect(page.getByRole("button", { name: "أنهيت الدرس" })).toBeVisible();
    await expect(done).toHaveCount(0);
  });

test("a book is opened and marked on its own page, and the back button shows the new state", async ({ page }) => {
  await login(page, "صاحب كتاب");
  await page.goto("/science/nahw?stage=1");
  const list = page.locator("main section");
  await expect(list.getByRole("button", { name: /مقروء/ })).toHaveCount(0);
  await expect(list.locator("a[target=_blank]")).toHaveCount(0);
  const row = list.locator("li", { has: page.locator('a[href^="/learn/book/shrh-alajrwmya?item="]') }).last();
  await row.getByRole("link").click();
  await page.waitForURL("**/learn/book/shrh-alajrwmya?item=*");
  await expect(page.getByText("غير متاح داخل التطبيق")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^فتح الكتب/ }).first()).toHaveAttribute("target", "_blank");
  await page.getByRole("button", { name: "وضع علامة مقروء" }).click();
  await expect(page.getByRole("button", { name: "مكتمل" })).toBeVisible();
  await page.getByRole("button", { name: "رجوع" }).click();
  await page.waitForURL("**/science/nahw?stage=1");
  await expect(row.locator("svg").first()).toHaveClass(/text-green/);
});

test("the button leads to the book's own file, not to a page about it", async ({ page }) => {
  await page.goto("/learn/book/mrahl-ttwr-aldrs-alnhwy");
  await expect(page.getByRole("link", { name: /^فتح الكتب/ })).toHaveAttribute("href", /^https:\/\/.+\.pdf$/);
});

test("the back button goes home from a page opened directly", async ({ page }) => {
  await page.goto("/science/tarikh-alnahw");
  await page.getByRole("button", { name: "رجوع" }).click();
  await page.waitForURL((u) => u.pathname === "/");
});

test("the back button returns to the section a video was opened from", async ({ page }) => {
  // Safari and Firefox lacked the navigation interface, and were sent to the home page
  await page.addInitScript(() => Object.defineProperty(window, "navigation", { value: undefined }));
  await fakeYouTube(page);
  await page.goto("/");
  await page.locator('a[href="/science/tarikh-alnahw"]').first().click();
  await page.waitForURL("**/science/tarikh-alnahw");
  await page.locator('main section a[href^="/learn/lesson/"]').first().click();
  await page.waitForURL("**/learn/lesson/*");
  await page.reload();
  await page.getByRole("button", { name: "رجوع" }).click();
  await page.waitForURL("**/science/tarikh-alnahw");
  await page.getByRole("button", { name: "رجوع" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  await expect(page.getByRole("button", { name: "رجوع" })).toHaveCount(0);
});

test("a video opened directly leads back to its section", async ({ page, context }) => {
  await fakeYouTube(page);
  await firstLesson(page);
  const other = await context.newPage();
  await fakeYouTube(other);
  await other.goto(page.url());
  await other.getByRole("button", { name: "رجوع" }).click();
  await other.waitForURL("**/science/tarikh-alnahw?stage=*");
});

test("a series has one button for each volume, with its number", async ({ page }) => {
  await page.goto("/learn/book/mjmwa-alftawa");
  const list = page.getByRole("region", { name: "فتح الكتب" }).getByRole("link");
  await expect(list).toHaveCount(9);
  await expect(list.nth(2)).toContainText("المجلد ٣");
  await expect(list.nth(2)).toHaveAttribute("href", /\/03_151465-1\.pdf$/);
  await expect(page.getByText("مقدمة")).toHaveCount(0);
});

test("a first login must give a name, and the device then stays logged in", async ({ page, context }) => {
  await page.goto("/login?next=/about");
  await page.getByRole("link", { name: "الدخول بحساب Google" }).click();
  await page.getByLabel("email").fill("new@gmail.com");
  await page.getByRole("button", { name: "choose" }).click();
  await page.waitForURL("**/about");
  await page.goto("/science/nahw");
  await expect(page.getByRole("heading", { name: "مرحبًا بك" })).toBeVisible();
  await page.getByLabel("الاسم").fill("وافد");
  await page.getByRole("button", { name: "متابعة" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "النحو" })).toBeVisible();
  const session = (await context.cookies()).find((c) => c.name === "maarij_local_user")!;
  expect(session.expires).toBeGreaterThan(Date.now() / 1000 + 390 * 86400);
});

test("the author's text is open and closes when pressed, and nothing is loaded ahead", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => new URL(r.url()).searchParams.has("_rsc") && asked.push(r.url()));
  await page.goto("/science/nahw");
  await page.waitForLoadState("networkidle");
  const text = page.locator("details", { hasText: "نص المؤلف لهذه المرحلة" });
  await expect(text.locator("p").first()).toBeVisible();
  await text.locator("summary").click();
  await expect(text.locator("p").first()).toBeHidden();
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  expect(asked).toEqual([]);
});

test("the login page lets a visitor continue as a guest", async ({ page }) => {
  await fakeYouTube(page);
  await page.goto("/login");
  await page.getByRole("link", { name: "المتابعة ضيفًا بلا حساب" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  await expect(page.locator("header").getByRole("link", { name: "دخول" })).toBeVisible();
  await firstLesson(page);
});

test("a report reaches the owner's bar, which nobody else sees, and leaves it when closed", async ({ page, browser }) => {
  const bar = (p: typeof page) => p.locator("summary", { hasText: "بلاغات عن أخطاء" });
  await page.goto("/learn/book/mjmwa-alftawa");
  await page.getByRole("button", { name: "الإبلاغ عن خطأ" }).click();
  await page.getByLabel("نوع الخطأ").selectOption("text_error");
  await page.getByLabel("اشرح باختصار").fill("رقم المجلد الثالث خطأ");
  await page.getByRole("button", { name: "إرسال" }).click();
  await expect(page.getByText("وصل بلاغك. شكرًا لك.")).toBeVisible();
  await page.reload();
  await expect(bar(page)).toHaveCount(0);

  const owner = await (await browser.newContext({ viewport: { width: 360, height: 740 } })).newPage();
  await owner.goto("/login?next=/about");
  await owner.getByRole("link", { name: "الدخول بحساب Google" }).click();
  await owner.getByLabel("email").fill("malik@gmail.com");
  await owner.getByRole("button", { name: "choose" }).click();
  await owner.waitForURL("**/about");
  await owner.getByLabel("الاسم").fill("مالك");
  await owner.getByRole("button", { name: "متابعة" }).click();
  await expect(owner.getByRole("heading", { level: 1, name: "عن التطبيق" })).toBeVisible();
  await bar(owner).click();
  const mine = owner.getByRole("listitem").filter({ hasText: "رقم المجلد الثالث خطأ" });
  await expect(mine.getByRole("link")).toHaveAttribute("href", "/learn/book/mjmwa-alftawa");
  expect(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.SHOT) await owner.screenshot({ path: process.env.SHOT });
  await mine.getByRole("button", { name: "تم" }).click();
  await expect(mine).toHaveCount(0);
});
