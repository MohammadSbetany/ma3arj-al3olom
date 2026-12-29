import AxeBuilder from "@axe-core/playwright";
import { expect, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import ar from "../../messages/ar.json";
import { fakeYouTube } from "./youtube";

/** The interface strings, read from the same file as the app reads them. */
export const m = ar;
export const fmt = (text: string, vars: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));
export const arabic = (n: number) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);

/** Rows of supabase/seed.sql, one for each kind of page. */
export const SLUG = {
  science: "nahw",
  /** a science whose first stage has a title without a link */
  scienceWithBareTitle: "sarf",
  /** a series of YouTube lessons; tests/e2e/prepare.ts gives its first lesson a clearly fake transcript */
  series: "mdkhl-ila-alm-allgha",
  /** a series of sound files, shown like a book */
  sound: "shrh-alfwakh-aljnya",
  /** one PDF file */
  oneFile: "mrahl-ttwr-aldrs-alnhwy",
  /** a book that sits in the first stage of النحو and opens at its source */
  linked: "shrh-alajrwmya",
  /** nine volumes, one file each */
  volumes: "mjmwa-alftawa",
  /** a title the book mentions, without a link yet */
  bare: "alasas-fy-alsrf",
  /** given clearly fake text by tests/e2e/prepare.ts, so that the reader has something to show */
  hosted: process.env.E2E_BOOK!,
} as const;

export const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "the page is wider than the screen").toBeLessThanOrEqual(0);

/** The first lesson of a series, as the app itself finds it. */
export async function lessonPath(request: APIRequestContext, slug: string = SLUG.series): Promise<string> {
  const r = await request.get(`/learn/series/${slug}`, { maxRedirects: 0 });
  expect(r.status(), slug).toBe(307);
  return new URL(r.headers().location, "http://x").pathname;
}

/** Each test's requests count against a limit of their own, never against another test's. */
let visitor = 0;
export const ownAddress = (page: Page, info: TestInfo) =>
  page.setExtraHTTPHeaders({ "x-forwarded-for": `10.${info.project.name.length}.${info.workerIndex % 250}.${++visitor % 250}` });

/** An address for this learner in this project only, so that a run at another size starts with a new account. */
export const mail = (name: string, info: TestInfo) => `${Buffer.from(`${name} ${info.project.name}`).toString("hex")}@gmail.com`;

/**
 * Through the Google button, with tests/e2e/fake-services.mjs standing in for Google. A name is asked for at the first
 * login only. The header shows the name as text on a computer and as the label of the account icon on a phone.
 */
export async function login(page: Page, email: string, name: string, next = "/about") {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByRole("link", { name: m.login.google }).click();
  await page.getByLabel("email").fill(email);
  await page.getByRole("button", { name: "choose" }).click();
  await page.waitForURL((u) => u.port !== process.env.FAKE_PORT && u.pathname !== "/auth/callback");
  const account = page.locator('header a[href="/account"]');
  await expect(account).toBeVisible();
  if (await page.getByRole("heading", { name: m.login.welcome }).count()) {
    await page.getByLabel(m.login.name, { exact: true }).fill(name);
    await page.getByRole("button", { name: m.login.enter }).click();
  }
  await expect(account).toHaveAccessibleName(name);
}

export type Watch = { problems: () => string[] };
/**
 * Listens for what should never happen on a page: an error in the console, a request of the site itself that fails,
 * and any request to another site. Nothing leaves the computer: other sites are refused, and YouTube's player is the
 * stand-in of tests/e2e/youtube.ts.
 */
export async function watch(page: Page, o: { allow?: (url: string, status: number) => boolean } = {}): Promise<Watch> {
  const found: string[] = [];
  const allowed = o.allow ?? (() => false);
  const here = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(url);
  await page.route((u) => !here(u.href) && /^https?:$/.test(u.protocol), (r) => {
    found.push(`asked another site: ${r.request().url()}`);
    return r.abort();
  });
  await fakeYouTube(page);
  page.on("console", (c) => {
    if (c.type() !== "error") return;
    const at = c.location().url;
    // the browser itself writes a line for an address that answers "not found" when the test expects exactly that
    if (/Failed to load resource/.test(c.text()) && allowed(at, 0)) return;
    found.push(`console: ${c.text()} ${at}`);
  });
  page.on("pageerror", (e) => found.push(`error: ${e.message}`));
  page.on("response", (r) => here(r.url()) && r.status() >= 400 && !allowed(r.url(), r.status()) && found.push(`${r.status()} ${r.url()}`));
  page.on("requestfailed", (r) => {
    // a page that is left cancels what it was still loading
    if (here(r.url()) && r.failure()?.errorText !== "net::ERR_ABORTED") found.push(`failed: ${r.url()} ${r.failure()?.errorText}`);
  });
  return { problems: () => found };
}

/** Only what stops somebody from using the page: findings that axe calls serious or critical. */
export async function axe(page: Page): Promise<string[]> {
  const r = await new AxeBuilder({ page }).analyze();
  return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target).join(" | ")}`);
}

/**
 * What can be measured of a page's design without comparing pictures. Returns one line for each thing that is wrong.
 * `touch` adds the size of everything meant to be tapped.
 *
 * Left out of the tap size, and why:
 *  - a link inside a sentence or a title in a list (drawn inline): it is as tall as its line of text, and WCAG 2.5.8
 *    leaves such links out; the rows of a list are far enough apart;
 *  - the "skip to content" link: it is off the screen until a keyboard reaches it;
 *  - the small link above a page's title that leads up to its stage or field (UP): it is 32px tall by design, and
 *    every-page.spec.ts keeps a test of its own for it, marked as a known defect;
 *  - anything inside YouTube's player or a book's own reader frame: not ours.
 */
export const UP = 'a[data-up], main header a[href^="/#"]';
export async function audit(page: Page, o: { touch: boolean; h1?: number }): Promise<string[]> {
  return page.evaluate(({ touch, h1, tap, up }) => {
    const out: string[] = [];
    const doc = document.documentElement;
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.display !== "none" && !el.closest("[hidden], [inert]");
    };
    const say = (el: Element) => `<${el.tagName.toLowerCase()}${el.id ? ` id="${el.id}"` : ""}${el.getAttribute("href") ? ` href="${el.getAttribute("href")}"` : ""}> «${(el.textContent ?? "").trim().slice(0, 40)}»`;
    const all = <T extends Element = HTMLElement>(q: string) => [...document.querySelectorAll<T>(q)];

    if (doc.lang !== "ar") out.push(`html lang is "${doc.lang}"`);
    if (doc.dir !== "rtl") out.push(`html dir is "${doc.dir}"`);
    if (getComputedStyle(document.body).direction !== "rtl") out.push("the body is not drawn right to left");
    if (doc.scrollWidth > doc.clientWidth) out.push(`wider than the screen by ${doc.scrollWidth - doc.clientWidth}px`);
    const heads = all("h1").filter(shown);
    if (heads.length !== h1) out.push(`${heads.length} h1 headings: ${heads.map((h) => h.textContent).join(" / ")}`);
    if (heads.some((h) => !(h.textContent ?? "").trim())) out.push("an empty h1");

    // pictures: a description, or marked as decoration
    for (const i of all<HTMLImageElement>("img")) if (i.getAttribute("alt") === null && i.getAttribute("role") !== "presentation" && i.getAttribute("aria-hidden") !== "true") out.push(`picture without alt: ${i.src}`);
    for (const s of all<SVGElement>("svg")) {
      const named = s.getAttribute("aria-label") || s.querySelector("title")?.textContent || s.getAttribute("aria-labelledby");
      if (s.getAttribute("aria-hidden") !== "true" && !named && !s.closest("[aria-hidden=true]")) out.push(`drawing neither named nor hidden, in ${say(s.parentElement!)}`);
    }

    // names: what a screen reader says for each control
    const byIds = (ids: string | null) => (ids ?? "").split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim();
    const name = (el: HTMLElement) => {
      const own = el.getAttribute("aria-label")?.trim() || byIds(el.getAttribute("aria-labelledby"));
      if (own) return own;
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)
        return [...(el.labels ?? [])].map((l) => l.textContent).join(" ").trim() || el.title;
      const pictures = [...el.querySelectorAll("img[alt], svg[aria-label]")].map((i) => i.getAttribute("alt") || i.getAttribute("aria-label")).join(" ");
      return ((el.textContent ?? "").trim() || pictures.trim() || el.title).trim();
    };
    const controls = all("a[href], button, summary, select, textarea, input:not([type=hidden]), [role=button], [role=tab]").filter((el) => !el.closest("iframe"));
    for (const el of controls) if (shown(el) && !name(el)) out.push(`no name: ${say(el)}`);

    // the bar at the top: everything inside the screen, nothing over anything else, no text cut
    const bar = document.querySelector("header");
    if (!bar) out.push("no header");
    else {
      const parts = [...bar.querySelectorAll<HTMLElement>("a, button")].filter(shown);
      const box = parts.map((p) => p.getBoundingClientRect());
      const barBox = bar.getBoundingClientRect();
      parts.forEach((p, i) => {
        const r = box[i];
        if (r.left < -0.5 || r.right > doc.clientWidth + 0.5) out.push(`header: outside the screen: ${say(p)}`);
        if (r.top < barBox.top - 0.5 || r.bottom > barBox.bottom + 0.5) out.push(`header: taller than the bar: ${say(p)}`);
        // a learner's name is cut on purpose (max-w-28 truncate)
        const cut = [p, ...p.querySelectorAll<HTMLElement>("*")].find((x) => !x.classList.contains("truncate") && getComputedStyle(x).overflow !== "visible" && x.scrollWidth > x.clientWidth + 1);
        if (cut) out.push(`header: text cut: ${say(p)}`);
        if (r.height > 0 && p.scrollHeight > p.clientHeight + 1 && getComputedStyle(p).overflowY !== "visible") out.push(`header: text cut in height: ${say(p)}`);
        for (let j = i + 1; j < parts.length; j++) {
          if (p.contains(parts[j]) || parts[j].contains(p)) continue;
          const w = Math.min(r.right, box[j].right) - Math.max(r.left, box[j].left);
          const h = Math.min(r.bottom, box[j].bottom) - Math.max(r.top, box[j].top);
          if (w > 1 && h > 1) out.push(`header: ${say(p)} lies over ${say(parts[j])}`);
        }
      });
      // the site's name stays on one line
      const home = bar.querySelector<HTMLElement>('a[href="/"]');
      if (!home || !shown(home)) out.push("header: no link home");
      else if (home.getBoundingClientRect().height > 48) out.push("header: the site's name is broken over two lines");
      if (!home?.querySelector("svg rect[fill='#1d5080']")) out.push("header: no logo");
    }

    if (touch) {
      for (const el of controls) {
        if (!shown(el) || el.matches("[disabled]") || el.matches('a[href="#main"]') || el.matches(up)) continue;
        if (getComputedStyle(el).display === "inline") continue;
        const r = el.getBoundingClientRect();
        if (r.height < tap) out.push(`only ${Math.round(r.height)}px tall: ${say(el)}`);
        if (r.width < tap - 16) out.push(`only ${Math.round(r.width)}px wide: ${say(el)}`);
      }
    }
    return out;
  }, { touch: o.touch, h1: o.h1 ?? 1, tap: 40, up: UP });
}

/**
 * Walks the page with the Tab key and returns what is wrong with each stop: every stop must be drawn with an outline,
 * and must be on the screen.
 */
export async function tabThrough(page: Page, stops: number): Promise<{ problems: string[]; seen: number }> {
  const problems: string[] = [];
  let seen = 0;
  for (let i = 0; i < stops; i++) {
    await page.keyboard.press("Tab");
    const at = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body || el.tagName === "IFRAME") return null;
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        what: `<${el.tagName.toLowerCase()}> «${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}»`,
        outline: s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2,
        // the browser scrolls a stop into view; a part of it may still sit under the fixed bar
        onScreen: r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight,
      };
    });
    if (!at) continue;
    seen++;
    if (!at.outline) problems.push(`no outline on ${at.what}`);
    if (!at.onScreen) problems.push(`off the screen: ${at.what}`);
  }
  return { problems, seen };
}
