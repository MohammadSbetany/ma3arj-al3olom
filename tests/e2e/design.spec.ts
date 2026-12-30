/**
 * Design and behaviour that every-page.spec.ts cannot see by looking at one page once: the keyboard, the dialog,
 * the icons, the two layouts of the header, and the owner's rules of CLAUDE.md that show in a page.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { lessonPath, m, noOverflow, SLUG, tabThrough, watch } from "./helpers";

const PHONE = { width: 360, height: 740 };
const COMPUTER = { width: 1280, height: 800 };
const SIZES = [["a phone", PHONE], ["a computer", COMPUTER]] as const;

test.describe("icons and the manifest", () => {
  const PNG = "89504e470d0a1a0a";
  const size = (b: Buffer) => `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;

  test("each answers as the kind of file it is", async ({ request }) => {
    for (const [path, type, starts] of [
      ["/favicon.ico", /^image\/(x-icon|vnd\.microsoft\.icon)/, "00000100"],
      ["/icon.svg", /^image\/svg\+xml/, Buffer.from("<svg").toString("hex")],
      ["/icon.png", /^image\/png/, PNG],
      ["/apple-icon.png", /^image\/png/, PNG],
      ["/icon-192.png", /^image\/png/, PNG],
      ["/icon-512.png", /^image\/png/, PNG],
      ["/kitab.webp", /^image\/webp/, Buffer.from("RIFF").toString("hex")],
      ["/manifest.webmanifest", /^application\/manifest\+json/, Buffer.from("{").toString("hex")],
    ] as const) {
      const r = await request.get(path);
      expect(r.status(), path).toBe(200);
      expect(r.headers()["content-type"], path).toMatch(type);
      expect((await r.body()).toString("hex").startsWith(starts), `${path} begins like its kind`).toBe(true);
    }
    for (const [path, want] of [["/icon.png", "96x96"], ["/apple-icon.png", "180x180"], ["/icon-192.png", "192x192"], ["/icon-512.png", "512x512"]] as const)
      expect(size(await (await request.get(path)).body()), path).toBe(want);
  });

  test("the manifest names the site in Arabic, and every icon it lists is there at the size it says", async ({ request }) => {
    const manifest = await (await request.get("/manifest.webmanifest")).json() as { name: string; short_name: string; lang: string; dir: string; start_url: string; icons: { src: string; sizes: string; type: string }[] };
    expect(manifest).toMatchObject({ name: m.app.name, short_name: m.app.name, lang: "ar", dir: "rtl", start_url: "/" });
    expect(manifest.icons.length).toBeGreaterThan(1);
    for (const icon of manifest.icons) {
      const r = await request.get(icon.src);
      expect(r.status(), icon.src).toBe(200);
      expect(r.headers()["content-type"]).toBe(icon.type);
      expect(size(await r.body()), icon.src).toBe(icon.sizes);
    }
  });

  test("a page's head points at icons and a manifest that exist", async ({ page, request }) => {
    await page.goto("/");
    const links = await page.locator('head link[rel~="icon"], head link[rel="apple-touch-icon"], head link[rel="manifest"]').evaluateAll((all) => all.map((l) => [l.getAttribute("rel"), l.getAttribute("href")] as const));
    const rels = links.map(([rel]) => rel);
    for (const rel of ["icon", "apple-touch-icon", "manifest"]) expect(rels, rel).toContain(rel);
    // Safari before version 26 leaves the tab without an icon when it is offered an SVG
    expect(links.filter(([rel, href]) => rel === "icon" && href?.includes(".svg"))).toEqual([]);
    for (const [rel, href] of links) expect((await request.get(href!)).status(), `${rel} ${href}`).toBe(200);
    await expect(page.locator('head meta[name="apple-mobile-web-app-title"]')).toHaveAttribute("content", m.app.name);
    await expect(page.locator('head meta[name="viewport"]')).toHaveAttribute("content", /width=device-width/);
  });

  test("the logo in the header and on the login page is the drawing of /icon.svg", async ({ page, request }) => {
    const file = await (await request.get("/icon.svg")).text();
    const shapes = (logo: Locator) => logo.locator("rect, path").evaluateAll((all) => all.map((s) => `${s.tagName} ${s.getAttribute("d") ?? s.getAttribute("rx")} ${s.getAttribute("fill")}`));
    const inFile = [...file.matchAll(/<(rect|path)[^>]*?(?:rx|d)="([^"]+)"[^>]*?fill="([^"]+)"/g)].map((x) => `${x[1]} ${x[2]} ${x[3]}`);
    expect(inFile).toHaveLength(3);
    for (const path of ["/", "/login", `/science/${SLUG.science}`]) {
      await page.goto(path);
      const logo = page.locator('header a[href="/"] svg');
      await expect(logo).toBeVisible();
      await expect(logo).toHaveAttribute("aria-hidden", "true");
      expect(await shapes(logo), path).toEqual(inFile);
    }
    const big = page.locator("main svg").first();
    await page.goto("/login");
    await expect(big).toBeVisible();
    expect(await shapes(big)).toEqual(inFile);
    expect((await big.boundingBox())!.width).toBeGreaterThan((await page.locator('header a[href="/"] svg').boundingBox())!.width);
  });
});

test.describe("the keyboard", () => {
  test("starts at a link that skips to the content, which is hidden until then", async ({ page }) => {
    await page.goto(`/science/${SLUG.science}`);
    const skip = page.getByRole("link", { name: m.nav.skip });
    await expect(skip).not.toBeInViewport();
    await page.keyboard.press("Tab");
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#main$/);
    // the next stop is inside the content, not back in the header
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest("main")))).toBe(true);
  });

  test("reaches everything on a science's page in the order it is read, each stop outlined", async ({ page }) => {
    await page.goto(`/science/${SLUG.scienceWithBareTitle}?stage=1`);
    const walk = await tabThrough(page, 60);
    expect(walk.problems).toEqual([]);
    expect(walk.seen).toBeGreaterThan(20);
    // the mark of a title without a link is a real button: Space presses it
    const mark = page.locator("main section button[aria-pressed]").first();
    await mark.focus();
    await page.keyboard.press("Space");
    await expect(mark).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Space");
    await expect(mark).toHaveAttribute("aria-pressed", "false");
  });

  test("opens and closes an author's text with Enter", async ({ page }) => {
    await page.goto("/");
    const text = page.locator("main details").first();
    await text.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(text).toHaveAttribute("open", "");
    await page.keyboard.press("Enter");
    await expect(text).not.toHaveAttribute("open", "");
  });

  test("moves between the tabs beside a video with the arrows", async ({ page }) => {
    await watch(page);
    await page.goto(await lessonPath(page.request));
    const tabs = page.getByRole("tab");
    await expect(tabs).toHaveCount(2);
    await expect(page.getByRole("tab", { name: m.lesson.lessons })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("tab", { name: m.lesson.lessons }).focus();
    // right to left: the next tab is on the left, and the previous one on the right
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: m.lesson.transcript })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText(m.lesson.auto)).toBeVisible();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("tab", { name: m.lesson.lessons })).toHaveAttribute("aria-selected", "true");
  });
});

for (const [where, viewport] of SIZES) {
  test.describe(`the report dialog on ${where}`, () => {
    test.use({ viewport });
    const inside = (page: Page) => page.evaluate(() => Boolean(document.activeElement?.closest("[role=dialog]")));

    test("keeps the keyboard inside, closes with Escape and gives the focus back", async ({ page }) => {
      await page.goto(`/learn/book/${SLUG.volumes}`);
      const open = page.getByRole("button", { name: m.lesson.report });
      await open.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: m.report.title });
      await expect(dialog).toBeVisible();
      expect(await inside(page)).toBe(true);
      // all the way round, forwards and backwards: never out to the page behind
      const stops = new Set<string>();
      for (const key of [...Array<string>(8).fill("Tab"), ...Array<string>(8).fill("Shift+Tab")]) {
        await page.keyboard.press(key);
        expect(await inside(page), key).toBe(true);
        stops.add(await page.evaluate(() => `${document.activeElement?.tagName} ${(document.activeElement as HTMLElement).getAttribute("name") ?? (document.activeElement as HTMLElement).getAttribute("aria-label") ?? document.activeElement?.textContent}`));
      }
      expect([...stops].sort()).toEqual([`BUTTON ${m.common.close}`, `BUTTON ${m.report.send}`, "SELECT kind", "TEXTAREA body"].sort());
      // the page behind is out of reach for a screen reader and for a finger
      expect(await page.locator("main").evaluate((el) => Boolean(el.closest("[aria-hidden=true], [inert]")))).toBe(true);
      // it fits the screen
      const box = (await dialog.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
      await noOverflow(page);

      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(open).toBeFocused();

      // the close button does the same
      await page.keyboard.press("Enter");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: m.common.close }).click();
      await expect(dialog).toHaveCount(0);
      await expect(open).toBeFocused();
    });
  });

  test.describe(`the header on ${where}`, () => {
    test.use({ viewport });
    const phone = viewport.width < 768;

    test("has the source book's link where there is room for it, and stays on top", async ({ page }) => {
      await page.goto(`/science/${SLUG.science}`);
      const header = page.locator("header").first();
      const inBar = header.getByRole("link", { name: m.pages.kitab.nav });
      const below = page.getByRole("navigation", { name: m.pages.kitab.nav }).getByRole("link", { name: m.pages.kitab.nav });
      await expect(inBar).toBeVisible({ visible: !phone });
      await expect(below).toBeVisible({ visible: phone });
      // the name of the site is whole, on one line, beside the logo
      const name = header.getByRole("link", { name: m.app.name, exact: true });
      await expect(name).toBeVisible();
      expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().height <= 48)).toBe(true);
      // one way to log in is shown, with a name a screen reader can say
      await expect(header.getByRole("link", { name: m.nav.login }).filter({ visible: true })).toHaveCount(1);
      await expect(header.getByRole("link", { name: m.nav.search })).toBeVisible();
      await expect(header.getByRole("button", { name: m.nav.theme })).toBeVisible();
      await expect(header.getByRole("button", { name: m.nav.back })).toBeVisible();

      await page.mouse.wheel(0, 1500);
      await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300);
      expect((await header.boundingBox())!.y).toBe(0);
    });

    test("leads to the source book, to search and home", async ({ page }) => {
      await page.goto(`/science/${SLUG.science}`);
      await page.getByRole("link", { name: m.pages.kitab.nav }).filter({ visible: true }).click();
      await expect(page).toHaveURL(/\/kitab$/);
      await page.locator("header").getByRole("link", { name: m.nav.search }).click();
      await expect(page).toHaveURL(/\/search$/);
      await page.locator("header").first().getByRole("link", { name: m.app.name, exact: true }).click();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole("heading", { level: 1, name: m.app.tagline })).toBeVisible();
    });
  });
}

test.describe("light and dark", () => {
  test("follows the device until the learner chooses, then keeps the choice", async ({ page }) => {
    const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
    const paper = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    expect(await theme()).toBe("dark");
    const dark = await paper();
    await page.getByRole("button", { name: m.nav.theme }).click();
    expect(await theme()).toBe("light");
    expect(await paper()).not.toBe(dark);
    // the choice is applied before the page is drawn, also on another page
    await page.goto("/kitab", { waitUntil: "commit" });
    await expect.poll(theme).toBe("light");
    await page.emulateMedia({ colorScheme: "light" });
    await page.getByRole("button", { name: m.nav.theme }).click();
    await page.reload();
    expect(await theme()).toBe("dark");
    expect(await paper()).toBe(dark);
  });
});

test.describe("the owner's rules that show in a page", () => {
  test("a title that opens has no mark and no outside link beside it; a title without a link has its mark", async ({ page }) => {
    for (const path of [`/science/${SLUG.scienceWithBareTitle}?stage=1`, `/science/${SLUG.science}?stage=1`, `/science/${SLUG.science}?stage=2`, "/science/irab-alquran"]) {
      await page.goto(path);
      const rows = await page.locator("main section ol li:has(> svg)").evaluateAll((all, noLink) => all.map((li) => ({
        title: li.querySelector("bdi")?.textContent ?? "",
        opens: [...li.querySelectorAll("a")].map((a) => a.getAttribute("href") ?? ""),
        outside: li.querySelectorAll('a[target="_blank"], a[href^="http"]').length,
        marks: [...li.querySelectorAll("button")].map((b) => b.textContent ?? ""),
        saysNoLink: (li.textContent ?? "").includes(noLink),
      })), m.item.noLink);
      expect(rows.length, path).toBeGreaterThan(2);
      for (const row of rows) {
        expect(row.title, path).not.toBe("");
        expect(row.outside, `${path} ${row.title}: an outside link`).toBe(0);
        if (row.opens.length) {
          expect(row.marks, `${path} ${row.title}: a mark beside a title that opens`).toEqual([]);
          expect(row.saysNoLink, row.title).toBe(false);
          for (const href of row.opens) expect(href, row.title).toMatch(/^\/learn\/(book\/[a-z0-9-]+\?item=\d+|lesson\/\d+)$/);
        } else {
          expect(row.saysNoLink, `${path} ${row.title}: says it has no link`).toBe(true);
          expect(row.marks, row.title).toHaveLength(1);
          expect(row.marks[0]).toContain(row.title);
        }
      }
    }
    // both kinds were really seen
    await page.goto(`/science/${SLUG.scienceWithBareTitle}?stage=1`);
    await expect(page.locator("main section button[aria-pressed]")).not.toHaveCount(0);
    await expect(page.locator('main section a[href^="/learn/"]')).not.toHaveCount(0);
  });

  test("the author's texts start closed on the home page and open on a science's page, and both answer a press", async ({ page }) => {
    await page.goto("/");
    const home = page.locator("main details");
    expect(await home.count()).toBeGreaterThan(1);
    await expect(page.locator("main details[open]")).toHaveCount(0);
    await home.first().locator("summary").click();
    await expect(home.first().locator("p").first()).toBeVisible();
    await home.first().locator("summary").click();
    await expect(home.first().locator("p").first()).toBeHidden();

    await page.goto(`/science/${SLUG.science}`);
    const texts = page.locator("main details");
    // the field's introduction, the science's, and the stage's own text
    await expect(texts).toHaveCount(3);
    await expect(page.locator("main details[open]")).toHaveCount(3);
    for (const n of [0, 1, 2]) {
      await texts.nth(n).locator("summary").click();
      await expect(texts.nth(n).locator("p").first()).toBeHidden();
    }
    // another stage shows its own text, open again
    await page.locator('a[aria-current="step"]').waitFor();
    await page.getByRole("navigation", { name: m.science.path }).getByRole("link").nth(1).click();
    await expect(page).toHaveURL(/stage=2/);
    const stage = page.locator("main section details");
    await expect(stage).toHaveAttribute("open", "");
    await expect(stage.locator("summary")).toHaveText(m.science.authorNote);
  });

  test("the pages the owner removed answer «not found» in Arabic, with a way home", async ({ page }) => {
    for (const path of ["/dashboard", "/admin", "/sources", "/terms", "/notes", "/assistant"]) {
      const answer = await page.goto(path);
      expect(answer?.status(), path).toBe(404);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(m.common.notFound);
      await expect(page.locator("main").getByRole("link", { name: m.common.backHome })).toHaveAttribute("href", "/");
    }
    // nothing in the frame of a page leads to them
    await expect(page.locator('a[href^="/dashboard"], a[href^="/admin"], a[href^="/sources"], a[href^="/terms"], a[href^="/notes"], a[href^="/assistant"]')).toHaveCount(0);
  });

  test("the privacy page carries no address to write to, and is reached from the footer of any page", async ({ page }) => {
    await page.goto(`/learn/book/${SLUG.volumes}`);
    await page.locator("footer").getByRole("link", { name: m.footer.privacy, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: m.pages.privacy.title })).toBeVisible();
    const html = await page.content();
    expect(html).not.toMatch(/mailto:/i);
    expect(await page.locator("main").innerText()).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    // people write through its report button instead
    await expect(page.locator("main").getByRole("button", { name: m.pages.privacy.report })).toBeVisible();
    await expect(page.locator("footer").getByRole("link")).toHaveText([m.footer.about, m.footer.privacy]);
  });

  test("a video plays in YouTube's own player with nothing drawn over it, and stops when the page is hidden", async ({ page }) => {
    const seen = await watch(page);
    await page.goto(await lessonPath(page.request));
    await page.waitForFunction(() => "fake" in window);
    const frame = page.locator("#player iframe");
    await expect(frame).toBeVisible();
    // whatever is on top at five points of the player is the player itself
    const box = (await frame.boundingBox())!;
    for (const [x, y] of [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]])
      expect(await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.tagName, [box.x + box.width * x, box.y + box.height * y]), `${x},${y}`).toBe("IFRAME");
    await page.evaluate(() => (window as unknown as { fake: { playVideo(): void } }).fake.playVideo());
    expect(await page.evaluate(() => (window as unknown as { fake: { state: number } }).fake.state)).toBe(1);
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(await page.evaluate(() => (window as unknown as { fake: { state: number } }).fake.state)).toBe(2);
    // no sound or video file is ever asked for
    expect(seen.problems()).toEqual([]);
    await expect(page.locator("audio, video")).toHaveCount(0);
  });

  test("sound lessons are links to their own site, never copies or a player of ours", async ({ page }) => {
    await page.goto(`/learn/book/${SLUG.sound}`);
    const lessons = page.getByRole("region", { name: m.item.openAudio }).getByRole("link");
    expect(await lessons.count()).toBeGreaterThan(5);
    for (const a of await lessons.all()) {
      await expect(a).toHaveAttribute("href", /^https:\/\/.+\.(mp3|m4a|ogg)$/i);
      await expect(a).toHaveAttribute("target", "_blank");
      await expect(a).toHaveAttribute("rel", /noopener/);
    }
    await expect(lessons.first()).toContainText("الدرس");
    await expect(page.locator("audio, video, source")).toHaveCount(0);
  });
});
