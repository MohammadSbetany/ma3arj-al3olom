// Asks every outside link of the content whether it still answers. Run by hand or once a week
// (.github/workflows/links.yml), never on a push: `pnpm links`, or `pnpm links --limit 20` to try it.
//
// It is a polite visitor:
//  - it reads the links from supabase/seed.sql, the committed copy of content/, and the source book's two addresses
//    from its page; never the owner's review files;
//  - one light request per link: HEAD, and when a site refuses HEAD, a GET of the first bytes only, cut off as soon
//    as the answer's first line has arrived. No file is ever downloaded;
//  - YouTube: only the form of each video's id, and YouTube's own oEmbed address for a video's existence. Never a
//    video, a sound track or a watch page;
//  - at most two requests at a time to one site, with a pause after each, a time limit, and one second try;
//  - a site that asks robots to prove they are human, or to slow down, is left alone: its links are reported as
//    "could not check", and nothing tries to get around it.
//
// The report has three lists: answering, dead, could not check. Only a dead link makes the command fail.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The only files read. Both are committed; the owner's review files are not content and are never opened. */
export const SOURCES = ["supabase/seed.sql", "app/(public)/kitab/page.tsx"];
/** Says what this is, and nothing about who runs it or for which site. */
export const USER_AGENT = "Mozilla/5.0 (compatible; link-checker/1.0)";
export const DEFAULTS = { perHost: 2, pauseMs: 1000, timeoutMs: 20_000, giveUpAfter: 5, firstBytes: 1024 };

/**
 * @typedef {{ url: string, kind: string, where: string[] }} Target one address, and the titles (slugs) that use it
 * @typedef {{ status?: number, error?: string, challenge?: boolean, retryAfter?: string | null }} Answer
 * @typedef {{ verdict: "ok" | "dead" | "unchecked", reason: string }} Verdict
 * @typedef {Target & Verdict & { asked: number, limited: boolean }} Result
 * @typedef {{ url: string, where: string[], reason?: string }} Bad something that is not an address or a video id at all
 * @typedef {{ fetch?: Function, wait?: (ms: number) => Promise<void>, pauseMs?: number, timeoutMs?: number, perHost?: number, giveUpAfter?: number, firstBytes?: number, onResult?: (r: Result) => void }} Options
 */

/* ---------- what to check ---------- */

/**
 * Every resource of the seed: its outside links and its YouTube lessons.
 * @param {string} sql
 * @returns {{ slug: string, title: string, links: string[], lessons: string[] }[]}
 */
export function readSeed(sql) {
  const resources = [];
  for (const line of sql.split("\n")) {
    const found = /^select import_resource\('(.*)'::jsonb\);$/.exec(line);
    if (!found) continue;
    const r = JSON.parse(found[1].replaceAll("''", "'"));
    resources.push({ slug: r.slug, title: r.title, links: (r.links ?? []).map((l) => l.url), lessons: (r.lessons ?? []).map((l) => l.id) });
  }
  return resources;
}

/** The source book's page keeps the id of the owner's file; its two addresses are built from it. */
export function kitabLinks(page) {
  const id = /const ID = "([\w-]+)"/.exec(page)?.[1];
  return id ? [`https://drive.google.com/file/d/${id}/view`, `https://drive.google.com/uc?export=download&id=${id}`] : [];
}

export const validVideoId = (id) => /^[\w-]{11}$/.test(id);
/** YouTube's own answer about one video: a few hundred bytes of JSON, with no player and no media. */
export const oembed = (id) => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;

/**
 * The list of checks: each address once, with the titles that use it.
 * `youtube`: "format" asks YouTube nothing; "first" asks about the first lesson of each series; "all" about every lesson.
 * @param {{ slug: string, title: string, links: string[], lessons: string[] }[]} resources
 * @param {{ youtube?: string, extra?: string[] }} [options]
 * @returns {{ targets: Target[], badIds: Bad[], malformed: Bad[] }}
 */
export function plan(resources, { youtube = "first", extra = [] } = {}) {
  const byUrl = new Map();
  const add = (url, where, kind) => {
    const t = byUrl.get(url) ?? { url, kind, where: [] };
    if (!t.where.includes(where)) t.where.push(where);
    byUrl.set(url, t);
  };
  const badIds = [];
  const malformed = [];
  for (const r of resources) {
    for (const url of r.links) {
      if (wellFormed(url)) add(url, r.slug, "link");
      else malformed.push({ url, where: [r.slug] });
    }
    r.lessons.forEach((id, n) => {
      if (!validVideoId(id)) badIds.push({ url: id, where: [r.slug] });
      else if (youtube === "all" || (youtube === "first" && n === 0)) add(oembed(id), r.slug, "youtube");
    });
  }
  for (const url of extra) add(url, "kitab", "link");
  return { targets: [...byUrl.values()], badIds, malformed };
}

export function wellFormed(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) && u.hostname.includes(".") && !/\s/.test(url);
  } catch {
    return false;
  }
}

/**
 * The same choice at every run, spread over the sites, so that a trial does not ask one site twenty times.
 * @param {Target[]} targets
 * @param {number} limit
 * @returns {Target[]}
 */
export function pick(targets, limit, seed = 20261230) {
  if (!limit || limit >= targets.length) return targets;
  let s = seed;
  const next = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const byHost = new Map();
  for (const t of targets) {
    const h = new URL(t.url).host;
    byHost.set(h, [...(byHost.get(h) ?? []), t]);
  }
  const hosts = [...byHost.values()].map((list) => list.map((t) => [next(), t]).sort((a, b) => a[0] - b[0]).map(([, t]) => t));
  const out = [];
  for (let round = 0; out.length < limit; round++) {
    const row = hosts.filter((h) => h[round]).map((h) => h[round]);
    if (!row.length) break;
    out.push(...row.slice(0, limit - out.length));
  }
  return out;
}

/* ---------- reading one answer ---------- */

/** Why a request got no answer at all. Only "dns" (the site's name does not exist) can mean a dead link. */
export function failure(error) {
  const code = error?.cause?.code ?? error?.code ?? "";
  if (error?.name === "TimeoutError" || error?.name === "AbortError" || /TIMEOUT/.test(code)) return "timeout";
  if (code === "ENOTFOUND") return "dns";
  // EAI_AGAIN is the resolver saying "try later", not "no such name"
  if (code === "EAI_AGAIN") return "dns-later";
  if (/CERT|SSL|TLS/.test(code)) return "certificate";
  return "network";
}

/** A page that asks the visitor to prove being human, whatever status it carries. */
export function isChallenge(status, headers) {
  const h = (k) => headers?.get?.(k) ?? "";
  if (h("cf-mitigated") === "challenge") return true;
  if ([403, 429, 503].includes(status) && (/cloudflare|ddos-guard|sucuri|akamai/i.test(h("server")) || h("x-sucuri-id") || h("x-datadome"))) return true;
  return false;
}

/**
 * The verdict for one answer:
 *  - "ok": the address answers;
 *  - "dead": the site says it is gone (404, 410), or the site's name does not exist;
 *  - "unchecked": anything that says nothing about the link itself: refused, limited, challenged, a server in
 *    trouble, a timeout. These are never called dead.
 * @param {Answer} answer
 * @returns {Verdict}
 */
export function classify(answer) {
  if (answer.error) {
    if (answer.error === "dns") return { verdict: "dead", reason: "the site's name does not exist" };
    return { verdict: "unchecked", reason: { timeout: "no answer in time", "dns-later": "the name service did not answer", certificate: "certificate problem", network: "connection failed" }[answer.error] ?? answer.error };
  }
  const { status } = answer;
  if (answer.challenge) return { verdict: "unchecked", reason: `asks visitors to prove they are human (${status})` };
  if (status >= 200 && status < 300) return { verdict: "ok", reason: String(status) };
  if (status === 404 || status === 410) return { verdict: "dead", reason: `${status}` };
  if (status === 429) return { verdict: "unchecked", reason: "asked to slow down (429)" };
  if (status === 401 || status === 403) return { verdict: "unchecked", reason: `refused (${status})` };
  if (status >= 500) return { verdict: "unchecked", reason: `the site is in trouble (${status})` };
  if (status >= 300 && status < 400) return { verdict: "unchecked", reason: `sends on without an end (${status})` };
  return { verdict: "unchecked", reason: `unexpected answer (${status})` };
}

/**
 * Whether a second, different request is worth it. Never after a challenge or a request to slow down.
 * @param {Answer} first
 * @returns {"get" | "same" | null}
 */
export function secondTry(first) {
  if (first.challenge || first.status === 429) return null;
  if (first.error) return first.error === "certificate" ? null : "same";
  // many sites refuse or mishandle HEAD; a "gone" is confirmed once before it is believed
  if ([400, 401, 403, 404, 405, 406, 410, 501].includes(first.status) || first.status >= 500) return "get";
  return null;
}

/* ---------- asking ---------- */

async function ask(url, method, o) {
  const headers = { "user-agent": USER_AGENT, accept: "*/*" };
  if (method === "GET" && o.range !== false) headers.range = `bytes=0-${o.firstBytes - 1}`;
  try {
    const r = await o.fetch(url, { method, headers, redirect: "follow", signal: AbortSignal.timeout(o.timeoutMs) });
    // the first line and the headers are all that is wanted: whatever the site meant to send after them is refused
    await r.body?.cancel().catch(() => {});
    return { status: r.status, challenge: isChallenge(r.status, r.headers), retryAfter: r.headers?.get?.("retry-after") ?? null };
  } catch (e) {
    return { error: failure(e) };
  }
}

/**
 * What two tries say together. The second one decides, with one exception: a site's name that was found on one try
 * and missing on the other is not called dead.
 * @param {Answer} first
 * @param {Answer | null} second
 * @returns {Verdict}
 */
export function settle(first, second) {
  if (!second) return classify(first);
  if (second.error === "dns" && first.error !== "dns") return { verdict: "unchecked", reason: "the site's name was not found on one try of two" };
  return classify(second);
}

/**
 * One link: HEAD (oEmbed answers GET only), then at most one more request.
 * @param {Target} target
 * @param {Options} [options]
 * @returns {Promise<Result>}
 */
export async function checkOne(target, options = {}) {
  const o = { ...DEFAULTS, fetch: globalThis.fetch, wait: (ms) => new Promise((ok) => setTimeout(ok, ms)), ...options };
  const small = target.kind === "youtube";
  const first = await ask(target.url, small ? "GET" : "HEAD", { ...o, range: !small });
  const again = secondTry(first);
  let second = null;
  if (again) {
    await o.wait(o.pauseMs);
    second = await ask(target.url, again === "get" || small ? "GET" : "HEAD", { ...o, range: !small });
  }
  const limited = [first, second].some((x) => x && (x.challenge || x.status === 429));
  return { ...target, ...settle(first, second), asked: second ? 2 : 1, limited };
}

/**
 * Every link, at most `perHost` at a time to one site with a pause after each. A site that challenges or limits
 * `giveUpAfter` times is not asked again in this run: the rest of its links are reported as "could not check".
 * @param {Target[]} targets
 * @param {Options} [options]
 * @returns {Promise<Result[]>}
 */
export async function checkAll(targets, options = {}) {
  const o = { ...DEFAULTS, fetch: globalThis.fetch, wait: (ms) => new Promise((ok) => setTimeout(ok, ms)), onResult: () => {}, ...options };
  const byHost = new Map();
  for (const t of targets) {
    const h = new URL(t.url).host;
    byHost.set(h, [...(byHost.get(h) ?? []), t]);
  }
  const results = [];
  await Promise.all([...byHost.values()].map(async (queue) => {
    let limited = 0;
    const worker = async () => {
      for (;;) {
        const t = queue.shift();
        if (!t) return;
        const r = limited >= o.giveUpAfter
          ? { ...t, verdict: "unchecked", reason: "the site asked to slow down or to prove being human; it was left alone", asked: 0, limited: true }
          : await checkOne(t, o);
        if (r.limited && r.asked) limited++;
        results.push(r);
        o.onResult(r);
        if (r.asked) await o.wait(o.pauseMs);
      }
    };
    await Promise.all(Array.from({ length: Math.min(o.perHost, queue.length) }, worker));
  }));
  return results;
}

/* ---------- the report ---------- */

/**
 * @param {(Target & Verdict)[]} results
 * @param {{ badIds?: Bad[], malformed?: Bad[] }} [bad]
 */
export function summarise(results, { badIds = [], malformed = [] } = {}) {
  const of = (v) => results.filter((r) => r.verdict === v);
  const dead = [...of("dead"), ...malformed.map((x) => ({ ...x, reason: "not a web address" })), ...badIds.map((x) => ({ ...x, reason: "not a YouTube video id" }))];
  return { ok: of("ok"), dead, unchecked: of("unchecked"), failed: dead.length > 0 };
}

export function markdown(s) {
  const row = (r) => `| ${r.where.join(", ")} | ${r.url} | ${r.reason} |`;
  const table = (list) => (list.length ? ["| Title (slug) | Address | Why |", "|---|---|---|", ...list.map(row)].join("\n") : "None.");
  const why = new Map();
  for (const r of s.unchecked) why.set(r.reason, (why.get(r.reason) ?? 0) + 1);
  return [
    "# Outside links",
    `${s.ok.length} answer, **${s.dead.length} dead**, ${s.unchecked.length} could not be checked.`,
    "## Dead", "The site says the page is gone (404 or 410), or the site's name no longer exists. Each was asked twice.", table(s.dead),
    "## Could not check", "Refused, limited, protected against robots, in trouble or too slow. This says nothing about the link itself; open these by hand.",
    [...why].map(([reason, n]) => `- ${n}: ${reason}`).join("\n"), table(s.unchecked),
  ].join("\n\n");
}

/* ---------- the command ---------- */

function args(argv) {
  const out = { youtube: "first", limit: 0, report: "", pauseMs: DEFAULTS.pauseMs, timeoutMs: DEFAULTS.timeoutMs, only: "" };
  for (let i = 0; i < argv.length; i++) {
    const [k, v] = argv[i].startsWith("--") && argv[i].includes("=") ? argv[i].slice(2).split("=") : [argv[i].replace(/^--/, ""), argv[++i]];
    if (k === "youtube" && ["format", "first", "all"].includes(v)) out.youtube = v;
    else if (k === "limit" && Number(v) > 0) out.limit = Number(v);
    else if (k === "report" && v) out.report = v;
    else if (k === "pause" && Number(v) >= 0) out.pauseMs = Number(v);
    else if (k === "timeout" && Number(v) > 0) out.timeoutMs = Number(v);
    else if (k === "only" && v) out.only = v;
    else throw new Error(`Usage: pnpm links [--limit N] [--only host] [--youtube format|first|all] [--pause ms] [--timeout ms] [--report file-without-extension]`);
  }
  return out;
}

async function main() {
  const o = args(process.argv.slice(2));
  const root = new URL("../", import.meta.url);
  const [seed, kitab] = SOURCES.map((f) => readFileSync(new URL(f, root), "utf8"));
  const all = plan(readSeed(seed), { youtube: o.youtube, extra: kitabLinks(kitab) });
  const wanted = o.only ? all.targets.filter((t) => new URL(t.url).host.endsWith(o.only)) : all.targets;
  const targets = pick(wanted, o.limit);
  console.log(`${targets.length} of ${all.targets.length} addresses to ask, at most ${DEFAULTS.perHost} at a time for each site, ${o.pauseMs} ms apart.`);
  let done = 0;
  const results = await checkAll(targets, {
    pauseMs: o.pauseMs, timeoutMs: o.timeoutMs,
    onResult: (r) => {
      done++;
      if (r.verdict !== "ok") console.log(`${r.verdict === "dead" ? "DEAD     " : "unchecked"} ${r.url}  (${r.reason}; ${r.where.join(", ")})`);
      if (done % 100 === 0) console.log(`… ${done} of ${targets.length}`);
    },
  });
  const s = summarise(results, o.limit || o.only ? {} : all);
  const text = markdown(s);
  if (o.report) {
    writeFileSync(`${o.report}.md`, text);
    writeFileSync(`${o.report}.json`, JSON.stringify({ dead: s.dead, unchecked: s.unchecked, ok: s.ok.length }, null, 1));
  }
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, text, { flag: "a" });
  console.log(`\n${s.ok.length} answer, ${s.dead.length} dead, ${s.unchecked.length} could not be checked.`);
  process.exitCode = s.failed ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
