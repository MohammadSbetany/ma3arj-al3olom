/** The weekly check of outside links (scripts/check-links.mjs), with every site imitated here: nothing leaves the computer. */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkAll, checkOne, classify, DEFAULTS, failure, isChallenge, kitabLinks, markdown, oembed, pick, plan, readSeed, secondTry, settle, SOURCES,
  summarise, USER_AGENT, validVideoId, wellFormed,
} from "@/scripts/check-links.mjs";

// a mistake in a test must never become a request to a real site
beforeEach(() => vi.stubGlobal("fetch", () => Promise.reject(new Error("no network in tests"))));

type Init = { method: string; headers: Record<string, string>; redirect: string; signal: AbortSignal };
type Answer = number | Error | { status: number; headers?: Record<string, string> };
const down = (code: string) => Object.assign(new TypeError("fetch failed"), { cause: { code } });
const late = () => new DOMException("too slow", "TimeoutError");

/** A site that gives the listed answers in turn, and remembers what it was asked and whether the rest was refused. */
function site(...answers: Answer[]) {
  const asked: { url: string; method: string; range?: string; agent: string }[] = [];
  const cancelled: string[] = [];
  let n = 0;
  const fetch = async (url: string, init: Init) => {
    asked.push({ url, method: init.method, range: init.headers.range, agent: init.headers["user-agent"] });
    const a = answers[Math.min(n++, answers.length - 1)];
    if (a instanceof Error) throw a;
    const { status, headers = {} } = typeof a === "number" ? { status: a } : a;
    return { status, headers: new Headers(headers), body: { cancel: async () => void cancelled.push(url) } };
  };
  return { fetch, asked, cancelled };
}
const quick = { wait: async () => {}, pauseMs: 0 };
const link = (url: string, kind = "link") => ({ url, kind, where: ["demo"] });
const check = (s: ReturnType<typeof site>, url = "https://books.test/a.pdf", kind = "link") => checkOne(link(url, kind), { ...quick, fetch: s.fetch });

describe("what is checked", () => {
  const sql = readFileSync("supabase/seed.sql", "utf8");
  const resources = readSeed(sql);

  it("reads the committed content only, never the owner's review files or a secret", () => {
    expect(SOURCES).toEqual(["supabase/seed.sql", "app/(public)/kitab/page.tsx"]);
    const ignored = readFileSync(".gitignore", "utf8");
    for (const f of SOURCES) expect(ignored).not.toContain(f);
    const script = readFileSync("scripts/check-links.mjs", "utf8");
    expect(script).not.toMatch(/REVIEW|missing-links|madhhab_review|zip-books|\.xlsx|\.csv|\.env\.(local|online)|["'`]\.env|DATABASE_URL|SUPABASE/);
    // it has no way to read a folder or a file somebody names on the command line
    expect(script).not.toMatch(/readdir|glob\(/);
    expect(script.match(/readFileSync\(/g)).toHaveLength(1);
  });

  it("finds every link and every lesson of the seed, each a whole address or a real video id", () => {
    expect(resources.length).toBeGreaterThan(1300);
    const links = resources.flatMap((r) => r.links);
    expect(links.length).toBeGreaterThan(3000);
    expect(links.filter((u) => !wellFormed(u))).toEqual([]);
    expect(resources.flatMap((r) => r.lessons).filter((id) => !validVideoId(id))).toEqual([]);
    expect(resources.find((r) => r.slug === "mjmwa-alftawa")?.links).toHaveLength(37);
    // a quote inside a title is doubled in SQL, and comes back as one
    expect(readSeed(`select import_resource('{"slug":"x","title":"it''s","links":[{"url":"https://a.test/1.pdf"}]}'::jsonb);\nselect import_people('[]'::jsonb);`))
      .toEqual([{ slug: "x", title: "it's", links: ["https://a.test/1.pdf"], lessons: [] }]);
  });

  it("asks about each address once, and about YouTube only as much as it is told to", () => {
    const two = [{ slug: "a", title: "", links: ["https://a.test/1.pdf", "https://a.test/2.pdf"], lessons: ["JK_J97ueOno", "uHJcbDOy7xA"] }, { slug: "b", title: "", links: ["https://a.test/1.pdf"], lessons: [] }];
    const first = plan(two);
    expect(first.targets.map((t) => [t.url, t.where, t.kind])).toEqual([
      ["https://a.test/1.pdf", ["a", "b"], "link"], ["https://a.test/2.pdf", ["a"], "link"], [oembed("JK_J97ueOno"), ["a"], "youtube"],
    ]);
    expect(plan(two, { youtube: "format" }).targets).toHaveLength(2);
    expect(plan(two, { youtube: "all" }).targets).toHaveLength(4);
    expect(plan(two, { extra: ["https://drive.test/x"] }).targets.at(-1)).toEqual({ url: "https://drive.test/x", kind: "link", where: ["kitab"] });
    // the whole list: every book link, and one question to YouTube for each series
    const real = plan(resources);
    expect(real.badIds).toEqual([]);
    expect(real.malformed).toEqual([]);
    expect(real.targets.filter((t) => t.kind === "youtube").length).toBeLessThan(600);
  });

  it("knows a video id and a web address by their form, and reports the ones that are not", () => {
    expect(["JK_J97ueOno", "a-b_c-d_e-f"].map(validVideoId)).toEqual([true, true]);
    expect(["", "short", "JK_J97ueOno1", "JK J97ueOno", "../../etc/pw", "JK_J97ueOn?"].map(validVideoId)).toEqual([false, false, false, false, false, false]);
    expect(["https://archive.org/download/a/1.pdf", "http://a.test/x", "https://www.noor-book.com/كتاب-pdf"].map(wellFormed)).toEqual([true, true, true]);
    expect(["javascript:alert(1)", "ftp://a.test/x", "https://localhost/x", "archive.org/x", "https://a.test/a b", ""].map(wellFormed)).toEqual([false, false, false, false, false, false]);
    const bad = plan([{ slug: "a", title: "", links: ["notalink"], lessons: ["bad id"] }]);
    expect(bad.targets).toEqual([]);
    expect(summarise([], bad)).toMatchObject({ failed: true, dead: [{ url: "notalink", reason: "not a web address" }, { url: "bad id", reason: "not a YouTube video id" }] });
  });

  it("YouTube is asked through its oEmbed address alone: no watch page, no player, no media", () => {
    const u = new URL(oembed("JK_J97ueOno"));
    expect(`${u.origin}${u.pathname}`).toBe("https://www.youtube.com/oembed");
    expect(u.searchParams.get("url")).toBe("https://www.youtube.com/watch?v=JK_J97ueOno");
    expect(u.searchParams.get("format")).toBe("json");
    const asked = plan(resources, { youtube: "all" }).targets.filter((t) => /youtu|googlevideo|ytimg/.test(t.url)).map((t) => t.url);
    expect(asked.length).toBeGreaterThan(5000);
    expect(asked.filter((url) => !url.startsWith("https://www.youtube.com/oembed?format=json&url="))).toEqual([]);
  });

  it("finds the source book's two addresses in its page", () => {
    expect(kitabLinks(readFileSync("app/(public)/kitab/page.tsx", "utf8"))).toEqual([
      expect.stringMatching(/^https:\/\/drive\.google\.com\/file\/d\/[\w-]+\/view$/), expect.stringMatching(/^https:\/\/drive\.google\.com\/uc\?export=download&id=[\w-]+$/),
    ]);
    expect(kitabLinks("no id here")).toEqual([]);
  });

  it("a trial takes the same few links at every run, from as many sites as it can", () => {
    const targets = plan(resources).targets;
    const some = pick(targets, 20);
    expect(some).toHaveLength(20);
    expect(pick(targets, 20)).toEqual(some);
    expect(new Set(some.map((t) => new URL(t.url).host)).size).toBe(20);
    expect(pick(targets, 0)).toBe(targets);
    expect(pick(targets.slice(0, 3), 20)).toHaveLength(3);
    // more than there are sites: a second round, never the same link twice
    const many = pick(targets, 120);
    expect(new Set(many.map((t) => t.url)).size).toBe(120);
  });
});

describe("reading an answer", () => {
  it("calls a link dead only when the site says it is gone, or the site's name does not exist", () => {
    expect([404, 410].map((status) => classify({ status }).verdict)).toEqual(["dead", "dead"]);
    expect(classify({ error: "dns" })).toEqual({ verdict: "dead", reason: "the site's name does not exist" });
    expect([200, 204, 206].map((status) => classify({ status }).verdict)).toEqual(["ok", "ok", "ok"]);
  });

  it("everything else says nothing about the link: it could not be checked", () => {
    for (const status of [301, 400, 401, 403, 405, 406, 418, 429, 451, 500, 502, 503, 504, 520, 999]) expect(classify({ status }).verdict, String(status)).toBe("unchecked");
    for (const error of ["timeout", "network", "certificate", "dns-later", "something new"]) expect(classify({ error }).verdict, error).toBe("unchecked");
    // a page that asks for proof of being human is never read as "gone", even when it carries 404
    expect(classify({ status: 404, challenge: true })).toEqual({ verdict: "unchecked", reason: "asks visitors to prove they are human (404)" });
    expect(classify({ status: 200, challenge: true }).verdict).toBe("unchecked");
    expect(classify({ status: 429 }).reason).toContain("slow down");
    expect(classify({ status: 403 }).reason).toContain("refused");
  });

  it("tells why a request got no answer", () => {
    expect(failure(down("ENOTFOUND"))).toBe("dns");
    expect(failure(down("EAI_AGAIN"))).toBe("dns-later");
    expect(failure(late())).toBe("timeout");
    expect(failure(down("UND_ERR_CONNECT_TIMEOUT"))).toBe("timeout");
    expect(failure(down("CERT_HAS_EXPIRED"))).toBe("certificate");
    expect(["ECONNREFUSED", "ECONNRESET", ""].map((c) => failure(down(c)))).toEqual(["network", "network", "network"]);
    expect(failure(new Error("anything"))).toBe("network");
    expect(failure(undefined)).toBe("network");
  });

  it("recognises a page that asks the visitor to prove being human", () => {
    const h = (o: Record<string, string>) => new Headers(o);
    expect(isChallenge(403, h({ "cf-mitigated": "challenge" }))).toBe(true);
    expect(isChallenge(200, h({ "cf-mitigated": "challenge" }))).toBe(true);
    expect(isChallenge(503, h({ server: "cloudflare" }))).toBe(true);
    expect(isChallenge(403, h({ server: "DDoS-Guard" }))).toBe(true);
    expect(isChallenge(403, h({ "x-datadome": "protected" }))).toBe(true);
    // a site behind the same company that simply answers is not a challenge
    expect(isChallenge(200, h({ server: "cloudflare" }))).toBe(false);
    expect(isChallenge(404, h({ server: "cloudflare" }))).toBe(false);
    expect(isChallenge(403, h({ server: "nginx" }))).toBe(false);
    expect(isChallenge(403, undefined)).toBe(false);
  });

  it("tries a second time only where that can tell more, and never against a limit or a challenge", () => {
    expect([404, 410, 405, 403, 401, 400, 501, 500, 503].map((status) => secondTry({ status }))).toEqual(Array(9).fill("get"));
    expect(["timeout", "network", "dns", "dns-later"].map((error) => secondTry({ error }))).toEqual(Array(4).fill("same"));
    expect([200, 206, 301].map((status) => secondTry({ status }))).toEqual([null, null, null]);
    expect(secondTry({ status: 429 })).toBeNull();
    expect(secondTry({ status: 403, challenge: true })).toBeNull();
    expect(secondTry({ status: 503, challenge: true })).toBeNull();
    expect(secondTry({ error: "certificate" })).toBeNull();
  });

  it("puts two tries together: the second decides, and a name missing only once is not dead", () => {
    expect(settle({ status: 404 }, null).verdict).toBe("dead");
    expect(settle({ status: 404 }, { status: 404 }).verdict).toBe("dead");
    expect(settle({ status: 404 }, { status: 206 }).verdict).toBe("ok");
    expect(settle({ status: 404 }, { error: "timeout" }).verdict).toBe("unchecked");
    expect(settle({ error: "dns" }, { error: "dns" }).verdict).toBe("dead");
    expect(settle({ error: "dns" }, { status: 200 }).verdict).toBe("ok");
    expect(settle({ error: "dns" }, { error: "timeout" }).verdict).toBe("unchecked");
    expect(settle({ error: "timeout" }, { error: "dns" })).toEqual({ verdict: "unchecked", reason: "the site's name was not found on one try of two" });
    expect(settle({ status: 500 }, { status: 410 }).verdict).toBe("dead");
  });
});

describe("asking one link", () => {
  it("sends one light request when the site answers, and names itself without naming anybody", async () => {
    const s = site(200);
    expect(await check(s)).toMatchObject({ verdict: "ok", asked: 1, url: "https://books.test/a.pdf", where: ["demo"] });
    expect(s.asked).toEqual([{ url: "https://books.test/a.pdf", method: "HEAD", range: undefined, agent: USER_AGENT }]);
    expect(USER_AGENT).toMatch(/^Mozilla\/5\.0 \(compatible; [a-z-]+\/[\d.]+\)$/);
    expect(USER_AGENT).not.toMatch(/maarij|ma3arj|olom|ulum|vercel|github|@|https?:/i);
  });

  it("when a site refuses HEAD, asks for the first bytes only and never takes the rest", async () => {
    const s = site(405, 206);
    expect(await check(s)).toMatchObject({ verdict: "ok", asked: 2 });
    expect(s.asked.map((a) => [a.method, a.range])).toEqual([["HEAD", undefined], ["GET", `bytes=0-${DEFAULTS.firstBytes - 1}`]]);
    // a site that ignores the range and starts sending the whole file is cut off at once
    const whole = site(403, 200);
    expect(await check(whole)).toMatchObject({ verdict: "ok" });
    expect(whole.cancelled).toHaveLength(2);
    expect(DEFAULTS.firstBytes).toBeLessThanOrEqual(4096);
  });

  it("believes «gone» only after asking twice", async () => {
    expect(await check(site(404, 404))).toMatchObject({ verdict: "dead", reason: "404", asked: 2 });
    expect(await check(site(410, 410))).toMatchObject({ verdict: "dead", reason: "410" });
    // HEAD is wrong on some sites
    expect(await check(site(404, 200))).toMatchObject({ verdict: "ok", asked: 2 });
    expect(await check(site(404, late()))).toMatchObject({ verdict: "unchecked", reason: "no answer in time" });
  });

  it("a site's name that does not exist twice is dead; once is not", async () => {
    expect(await check(site(down("ENOTFOUND"), down("ENOTFOUND")))).toMatchObject({ verdict: "dead", asked: 2 });
    expect(await check(site(down("ENOTFOUND"), 200))).toMatchObject({ verdict: "ok" });
    expect(await check(site(down("ENOTFOUND"), late()))).toMatchObject({ verdict: "unchecked" });
    expect(await check(site(down("EAI_AGAIN"), down("EAI_AGAIN")))).toMatchObject({ verdict: "unchecked", reason: "the name service did not answer" });
    expect(await check(site(down("ECONNRESET"), down("ENOTFOUND")))).toMatchObject({ verdict: "unchecked" });
  });

  it("a timeout or a broken connection gets one more try, then is left as not checked", async () => {
    const slow = site(late(), late());
    expect(await check(slow)).toMatchObject({ verdict: "unchecked", reason: "no answer in time", asked: 2 });
    expect(slow.asked.map((a) => a.method)).toEqual(["HEAD", "HEAD"]);
    expect(await check(site(down("ECONNREFUSED"), 200))).toMatchObject({ verdict: "ok", asked: 2 });
    expect(await check(site(500, 503))).toMatchObject({ verdict: "unchecked", reason: "the site is in trouble (503)" });
    expect(await check(site(403, 403))).toMatchObject({ verdict: "unchecked", reason: "refused (403)" });
  });

  it("a limit or a robot check is taken as the answer: no second request, no other name, no way around", async () => {
    const refusals: Answer[] = [429, { status: 403, headers: { "cf-mitigated": "challenge" } }, { status: 503, headers: { server: "cloudflare" } }];
    for (const answer of refusals) {
      const s = site(answer, 200);
      expect(await check(s)).toMatchObject({ verdict: "unchecked", asked: 1, limited: true });
      expect(s.asked).toHaveLength(1);
    }
    // a challenge met on the second request is not argued with either
    const s = site(405, { status: 403, headers: { "cf-mitigated": "challenge" } }, 200);
    expect(await check(s)).toMatchObject({ verdict: "unchecked", asked: 2, limited: true });
    expect(s.asked).toHaveLength(2);
    expect(new Set(s.asked.map((a) => a.agent))).toEqual(new Set([USER_AGENT]));
  });

  it("waits between its two tries, and gives every request a time limit", async () => {
    const waits: number[] = [];
    const signals: AbortSignal[] = [];
    const fetch = async (_: string, init: Init) => {
      signals.push(init.signal);
      return { status: 404, headers: new Headers(), body: null };
    };
    await checkOne(link("https://books.test/a.pdf"), { fetch, wait: async (ms: number) => void waits.push(ms), pauseMs: 700 });
    expect(waits).toEqual([700]);
    expect(signals).toHaveLength(2);
    expect(signals.every((s) => s instanceof AbortSignal)).toBe(true);
    expect(DEFAULTS).toMatchObject({ perHost: 2, timeoutMs: 20_000 });
    expect(DEFAULTS.pauseMs).toBeGreaterThanOrEqual(500);
  });

  it("asks YouTube with a small GET: found, gone, or not to be said", async () => {
    const found = site(200);
    expect(await check(found, oembed("JK_J97ueOno"), "youtube")).toMatchObject({ verdict: "ok", asked: 1 });
    expect(found.asked).toEqual([{ url: oembed("JK_J97ueOno"), method: "GET", range: undefined, agent: USER_AGENT }]);
    expect(await check(site(404, 404), oembed("JK_J97ueOno"), "youtube")).toMatchObject({ verdict: "dead" });
    // a private video, or one that may not be shown elsewhere, still exists
    const closed = site(401, 401);
    expect(await check(closed, oembed("JK_J97ueOno"), "youtube")).toMatchObject({ verdict: "unchecked", reason: "refused (401)" });
    expect(closed.asked.map((a) => a.method)).toEqual(["GET", "GET"]);
  });
});

describe("asking all of them", () => {
  it("never has more than two requests open at one site, pauses after each, and visits other sites meanwhile", async () => {
    const open = new Map<string, number>();
    const most = new Map<string, number>();
    let together = 0, mostTogether = 0;
    const fetch = async (url: string) => {
      const host = new URL(url).host;
      open.set(host, (open.get(host) ?? 0) + 1);
      most.set(host, Math.max(most.get(host) ?? 0, open.get(host)!));
      mostTogether = Math.max(mostTogether, ++together);
      await new Promise((ok) => setTimeout(ok, 3));
      open.set(host, open.get(host)! - 1);
      together--;
      return { status: 200, headers: new Headers(), body: null };
    };
    const waits: number[] = [];
    const targets = ["a.test", "b.test", "c.test"].flatMap((host) => Array.from({ length: 9 }, (_, n) => link(`https://${host}/${n}.pdf`)));
    const results = await checkAll(targets, { fetch, wait: async (ms: number) => void waits.push(ms), pauseMs: 400 });
    expect(results).toHaveLength(27);
    expect(results.every((r) => r.verdict === "ok")).toBe(true);
    expect([...most.values()]).toEqual([2, 2, 2]);
    expect(mostTogether).toBeGreaterThan(2);
    expect(waits).toEqual(Array(27).fill(400));
  });

  it("leaves a site alone once it has said five times to slow down or to prove being human", async () => {
    const busy = site(429);
    const fine = site(200);
    const fetch = (url: string, init: Init) => (url.includes("busy.test") ? busy : fine).fetch(url, init);
    const targets = [...Array.from({ length: 40 }, (_, n) => link(`https://busy.test/${n}.pdf`)), ...Array.from({ length: 4 }, (_, n) => link(`https://fine.test/${n}.pdf`))];
    const seen: string[] = [];
    const results = await checkAll(targets, { ...quick, fetch, onResult: (r: { verdict: string }) => void seen.push(r.verdict) });
    // two requests can be on their way when the fifth refusal arrives
    expect(busy.asked.length).toBeGreaterThanOrEqual(5);
    expect(busy.asked.length).toBeLessThanOrEqual(6);
    const left = results.filter((r) => r.url.includes("busy.test"));
    expect(left).toHaveLength(40);
    expect(left.every((r) => r.verdict === "unchecked")).toBe(true);
    expect(left.filter((r) => r.asked === 0)[0].reason).toContain("left alone");
    expect(results.filter((r) => r.url.includes("fine.test")).map((r) => r.verdict)).toEqual(["ok", "ok", "ok", "ok"]);
    expect(seen).toHaveLength(44);
  });
});

describe("the report", () => {
  const results = [
    { ...link("https://a.test/ok.pdf"), verdict: "ok" as const, reason: "200" },
    { ...link("https://a.test/gone.pdf"), verdict: "dead" as const, reason: "404" },
    { ...link("https://b.test/shut.pdf"), verdict: "unchecked" as const, reason: "refused (403)" },
    { ...link("https://c.test/slow.pdf"), verdict: "unchecked" as const, reason: "no answer in time" },
    { ...link("https://c.test/slow2.pdf"), verdict: "unchecked" as const, reason: "no answer in time" },
  ];

  it("fails for a dead link only", () => {
    expect(summarise(results).failed).toBe(true);
    expect(summarise(results.filter((r) => r.verdict !== "dead")).failed).toBe(false);
    expect(summarise(results.filter((r) => r.verdict === "unchecked")).failed).toBe(false);
    expect(summarise([]).failed).toBe(false);
    const s = summarise(results);
    expect([s.ok.length, s.dead.length, s.unchecked.length]).toEqual([1, 1, 3]);
  });

  it("keeps «dead» apart from «could not check», with the title each belongs to and the reason", () => {
    const text = markdown(summarise(results));
    const [, dead, unchecked] = text.split(/^## /m);
    expect(text).toContain("1 answer, **1 dead**, 3 could not be checked.");
    expect(dead).toContain("| demo | https://a.test/gone.pdf | 404 |");
    expect(dead).not.toContain("b.test");
    expect(unchecked).toContain("| demo | https://b.test/shut.pdf | refused (403) |");
    expect(unchecked).toContain("- 2: no answer in time");
    expect(unchecked).not.toContain("gone.pdf");
    expect(markdown(summarise([results[0]]))).toContain("None.");
  });
});
