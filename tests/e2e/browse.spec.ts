import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const noOverflow = async (page: import("@playwright/test").Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test("from home to a stage, with alternatives and extras", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.getByRole("link", { name: /^النحو/ }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "النحو" })).toBeVisible();
  await page.getByRole("link", { name: /المرحلة الأولى/ }).click();
  await expect(page.getByText("اختر ١ من ٢")).toBeVisible();
  const author = page.locator("details", { hasText: "نص المؤلف لهذه المرحلة" });
  await expect(author.getByText("التحفة السنية شرح المقدمة الآجرومية").first()).toBeVisible();
  await expect(page.getByText("اختياري", { exact: true }).first()).toBeVisible();
  // the choice is remembered for a guest
  const pick = page.getByRole("button", { name: "اختيار هذا" }).first();
  await pick.click();
  await page.reload();
  await expect(page.getByRole("button", { name: "اختيارك" })).toBeVisible();
  await noOverflow(page);
});

for (const path of ["/", "/science/nahw", "/science/kutub-altafsir", "/search?q=%D8%A7%D9%84%D9%86%D8%AD%D9%88", "/about", "/privacy", "/kitab", "/science/sarf", "/science/tarikh-alnahw", "/login", "/learn/book/shrh-alajrwmya", "/learn/book/shrh-mshkl-alathar", "/learn/book/sbl-alhda-walrshad-fy-syra-khyr-alabad", "/learn/book/althfa-alsnya-shrh-almqdma-alajrwmya"]) {
  for (const theme of ["light", "dark"] as const) {
    test(`accessibility and width ${path} ${theme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto(path);
      await page.waitForTimeout(400);
      const r = await new AxeBuilder({ page }).analyze();
      expect(r.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target).join(" | ")}`)).toEqual([]);
      await noOverflow(page);
    });
  }
}

test("the source book has its own page, reached from the bar", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "كتاب معارج العلوم" }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "معارج العلوم من الأمية إلى الإمامة" })).toBeVisible();
  await expect(page.getByRole("link", { name: /قراءة الكتاب/ })).toHaveAttribute("target", "_blank");
  await expect(page.getByRole("link", { name: /تنزيل الكتاب/ })).toHaveAttribute("href", /^https:\/\/drive\.google\.com\/uc\?export=download&id=/);
});

test("where one book is enough, the step says so", async ({ page }) => {
  await page.goto("/science/irab-alquran");
  await expect(page.getByText("يكفي كتاب واحد من هذه الكتب الخمسة.")).toBeVisible();
  await expect(page.getByText("اختر ١ من ٥")).toBeVisible();
});

test("a title without a link is shown, and three parts have three buttons", async ({ page }) => {
  await page.goto("/science/sarf?stage=1");
  await expect(page.getByText("الأساس في الصرف", { exact: true })).toBeVisible();
  await expect(page.getByText("لا يوجد له رابط بعد.").first()).toBeVisible();
  await page.goto("/science/nahw?stage=2");
  await expect(page.getByRole("link", { name: /^الجزء . ?: ما يستشهد به/ })).toHaveCount(3);
});

test("the Shafi'i section opens by address and by search", async ({ page }) => {
  for (const p of ["/science/fiqh-madhhabi", "/science/masail-alusul", "/science/qawaid-usuliyya", "/science/qawaid-fiqhiyya", "/learn/book/mnhaj-altalbyn"]) {
    expect((await page.goto(p))?.status(), p).toBe(200);
    await noOverflow(page);
  }
  await page.goto(`/search?q=${encodeURIComponent("منهاج الطالبين")}`);
  await expect(page.getByRole("link", { name: /منهاج الطالبين/ }).first()).toBeVisible();
});

test("the iPhone's home-screen app sends downloads to Safari, and nobody else is affected", async ({ browser }) => {
  const ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
  const open = async (standalone: boolean) => {
    const page = await (await browser.newContext({ userAgent: ua, viewport: { width: 360, height: 740 } })).newPage();
    if (standalone) await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
    return page;
  };
  const app = await open(true), safari = await open(false);
  const button = (p: typeof app) => p.locator("main").getByRole("link", { name: /فتح الكتب|تنزيل الكتاب/ });
  for (const [path, file] of [["/learn/book/adab-albhth-walmnazra", "https://saaid.org/book/downloadurl.php?type=pdf&id=18140"], ["/learn/book/dlyl-alaqwl-alhayra-fy-kshf-almdhahb-almaasra", /^https:\/\/.*\.doc$/], ["/kitab", /^https:\/\/drive\.google\.com\/uc\?export=download/]] as const) {
    await safari.goto(path);
    await expect(button(safari)).toHaveAttribute("href", file);
    await app.goto(path);
    await expect(button(app)).toHaveAttribute("href", `x-safari-${await button(safari).getAttribute("href")}`);
  }
  // Google Drive shows the file itself, so it opens the same way in both
  for (const p of [safari, app]) {
    await p.goto("/learn/book/sfqat-rabha");
    await expect(button(p)).toHaveAttribute("href", /^https:\/\/drive\.google\.com\/file\/d\/[\w-]+\/view$/);
  }
  await app.goto("/kitab");
  await button(app).click();
  await expect(app.getByText("افتح الموقع في Safari لتنزيل هذا الكتاب.")).toBeVisible();
  await noOverflow(app);
  if (process.env.SHOT) await app.screenshot({ path: process.env.SHOT });
  await app.getByRole("button", { name: "إغلاق" }).click();
  await expect(app.getByRole("button", { name: "نسخ الرابط" })).toHaveCount(0);
});
