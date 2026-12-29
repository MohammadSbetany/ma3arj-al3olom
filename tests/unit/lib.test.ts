/** The small functions of lib/ that had no test of their own: each is only reached through a page elsewhere. */
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { accessOf, type ItemView } from "@/lib/catalog";
import { apply, supersede, type Entry } from "@/lib/client/progress-store";
import { startGoogle } from "@/lib/google";
import { canOpen, itemHref } from "@/lib/hrefs";
import { bad, clean, clientIp, sameOrigin, siteOrigin, toId } from "@/lib/http";
import { digits, fmt, latin, num } from "@/lib/i18n";
import { format, parse, total, union, within } from "@/lib/progress/ranges";
import { emptyProgress, lessonsInRange, type Progress } from "@/lib/progress/rules";
import { signedUrl } from "@/lib/r2";
import { request } from "../request";

const progress = (o: Partial<Progress> = {}): Progress => ({ ...emptyProgress(), ...o });
// clearly made-up rows, in the shape the catalogue gives
const item = (o: Partial<ItemView> = {}): ItemView => ({
  id: 1, option: 1, role: "core", kind: "book", resourceId: 11, rangeFrom: null, rangeTo: null, pages: null, lessons: [], slug: "kitab", title: "كتاب تجريبي",
  person: "مؤلف تجريبي", note: null, linkNote: null, links: [], access: "link", lessonCount: 0, ...o,
});
const series = (o: Partial<ItemView> = {}) => item({
  id: 2, kind: "video_series", access: "video", title: "سلسلة تجريبية", slug: "silsila", lessonCount: 2,
  lessons: [{ id: 21, durationS: 100, available: true }, { id: 22, durationS: 100, available: true }], ...o,
});
const done = { position: 0, watched: [], done: true, at: 1 };

describe("where a title leads", () => {
  it("a title without a link leads nowhere; everything else opens", () => {
    expect(canOpen({ access: "none" })).toBe(false);
    expect((["video", "text", "pdf", "embed", "link"] as const).map((access) => canOpen({ access }))).toEqual([true, true, true, true, true]);
  });

  it("a series opens at its first unfinished lesson, and at the first one again when all are finished", () => {
    const s = series();
    expect(itemHref(s, progress())).toBe("/learn/lesson/21");
    expect(itemHref(s, progress({ lessons: { 21: done } }))).toBe("/learn/lesson/22");
    expect(itemHref(s, progress({ lessons: { 21: done, 22: done } }))).toBe("/learn/lesson/21");
  });

  it("stays inside the lessons the step asks for, and skips the ones that are gone", () => {
    const three = [{ id: 21, durationS: 100, available: true }, { id: 22, durationS: 100, available: false }, { id: 23, durationS: 100, available: true }, { id: 24, durationS: null, available: true }];
    expect(itemHref(series({ lessons: three, rangeFrom: 2, rangeTo: 3 }), progress())).toBe("/learn/lesson/23");
    expect(lessonsInRange(series({ lessons: three, rangeFrom: 2, rangeTo: 3 })).map((l) => l.id)).toEqual([23]);
    expect(lessonsInRange(series({ lessons: three })).map((l) => l.id)).toEqual([21, 23, 24]);
    expect(lessonsInRange(series({ lessons: three, rangeFrom: 4 })).map((l) => l.id)).toEqual([24]);
    expect(lessonsInRange(series({ lessons: three, rangeTo: 1 })).map((l) => l.id)).toEqual([21]);
  });

  it("a book, and a series with nothing left to play, open on the title's own page with the step it was opened from", () => {
    expect(itemHref(item({ id: 9, slug: "kitab" }), progress())).toBe("/learn/book/kitab?item=9");
    expect(itemHref(series({ id: 4, slug: "silsila", lessons: [{ id: 21, durationS: 1, available: false }] }), progress())).toBe("/learn/book/silsila?item=4");
    expect(itemHref(series({ id: 4, slug: "sawt", access: "link", lessons: [] }), progress())).toBe("/learn/book/sawt?item=4");
  });
});

describe("how a title may be opened", () => {
  const r = (o: Partial<Parameters<typeof accessOf>[0]> = {}) => ({ kind: "book" as const, rights: "unknown", text_from: "none", has_pdf: false, archive_org_id: null, ...o });

  it("text whose rights are unknown or link-only is never served: it opens at its source, or is a title only", () => {
    for (const rights of ["unknown", "link_only"]) {
      expect(accessOf(r({ rights, text_from: "manual", has_pdf: true, archive_org_id: "a" }), false, true)).toBe("link");
      expect(accessOf(r({ rights, text_from: "manual", has_pdf: true, archive_org_id: "a" }), false, false)).toBe("none");
    }
  });

  it("a recorded right shows the text, then the PDF; the Internet Archive's reader needs its own permission", () => {
    for (const rights of ["public_domain", "licensed", "permission_granted"]) {
      expect(accessOf(r({ rights, text_from: "manual", has_pdf: true }), false, true)).toBe("text");
      expect(accessOf(r({ rights, has_pdf: true }), false, true)).toBe("pdf");
      expect(accessOf(r({ rights }), false, true)).toBe("link");
      expect(accessOf(r({ rights }), false, false)).toBe("none");
    }
    expect(accessOf(r({ rights: "embed_only", archive_org_id: "a" }), false, true)).toBe("embed");
    expect(accessOf(r({ rights: "embed_only" }), false, true)).toBe("link");
    expect(accessOf(r({ rights: "embed_only", text_from: "manual", has_pdf: true }), false, false)).toBe("none");
  });

  it("a series plays when it has lessons, and is otherwise a link (sound files, a page) or a title", () => {
    for (const kind of ["video", "video_series"] as const) {
      expect(accessOf(r({ kind, rights: "embed_only" }), true, false)).toBe("video");
      expect(accessOf(r({ kind, rights: "embed_only" }), false, true)).toBe("link");
      expect(accessOf(r({ kind, rights: "public_domain", text_from: "manual", has_pdf: true }), false, false)).toBe("none");
    }
  });
});

describe("pages and seconds as ranges", () => {
  it("counts only what lies inside the asked stretch", () => {
    expect(within([[0, 10], [20, 30]], 5, 25)).toBe(10);
    expect(within([[0, 10]], 10, 20)).toBe(0);
    expect(within([[5, 8], [6, 12]], 0, 100)).toBe(7);
    expect(within([], 0, 100)).toBe(0);
  });

  it("joins two lists without counting anything twice", () => {
    expect(union([[0, 5]], [[3, 9], [20, 21]])).toEqual([[0, 9], [20, 21]]);
    expect(total(union([[0, 5]], [[5, 10]]))).toBe(10);
    expect(total([[3, 3], [9, 4]])).toBe(0);
  });

  it("reads and writes the database's own form, and nothing else", () => {
    expect(parse(null)).toEqual([]);
    expect(parse("")).toEqual([]);
    expect(parse("{}")).toEqual([]);
    expect(parse("{[1,3),[7,9)}")).toEqual([[1, 3], [7, 9]]);
    expect(parse("[1,3]; drop table lessons")).toEqual([]);
    expect(format([])).toBe("{}");
    expect(format([[7, 9], [1, 3], [2, 4], [-5, 0], [NaN, 3]])).toBe("{[1,4),[7,9)}");
  });
});

describe("a learner's saves, one after another", () => {
  it("marks and unmarks a title, and replaces a choice", () => {
    let p = apply(emptyProgress(), { type: "item", id: 3, done: true });
    expect(p.items).toEqual({ 3: true });
    p = apply(p, { type: "choice", id: 8, options: [2] });
    p = apply(p, { type: "choice", id: 8, options: [1] });
    expect(p.choices).toEqual({ 8: [1] });
    p = apply(p, { type: "item", id: 3, done: false });
    expect(p.items).toEqual({});
    // opening a science changes nothing that is counted
    expect(apply(p, { type: "enroll", id: 1 })).toBe(p);
  });

  it("never changes the copy it was given", () => {
    const before = emptyProgress();
    apply(before, { type: "item", id: 3, done: true });
    apply(before, { type: "book", id: 4, last: 2, read: [[1, 3]], at: 5 });
    expect(before).toEqual(emptyProgress());
  });

  it("reading a book keeps every page read and the latest place", () => {
    const first = apply(emptyProgress(), { type: "book", id: 4, last: 9, read: [[1, 3]], at: 5 });
    const later = apply(first, { type: "book", id: 4, last: 2, read: [[8, 10]], at: 6 });
    expect(later.books[4]).toEqual({ last: 2, read: [[1, 3], [8, 10]], at: 6 });
    // an older save that arrives late adds its pages and leaves the place alone
    expect(apply(later, { type: "book", id: 4, last: 50, read: [[3, 4]], at: 1 }).books[4]).toEqual({ last: 2, read: [[1, 4], [8, 10]], at: 6 });
  });

  it("a newer save of the same thing takes the place of the one still waiting", () => {
    const mark: Entry = { type: "item", id: 3, done: true };
    const unmark: Entry = { type: "item", id: 3, done: false };
    const other: Entry = { type: "item", id: 4, done: true };
    const pick: Entry = { type: "choice", id: 3, options: [1] };
    expect(supersede([mark, other, pick], unmark)).toEqual([other, pick, unmark]);
    expect(supersede([], mark)).toEqual([mark]);
  });
});

describe("requests", () => {
  const req = (headers: Record<string, string>, url = "http://app.test/api/progress") => new Request(url, { method: "POST", headers });

  it("a number in an address is digits only, and not endless", () => {
    expect(["1", "42", "000123456789"].map(toId)).toEqual([1, 42, 123456789]);
    expect(["", "0x10", "1e3", "-1", "1.5", " 1", "1 ", "١٢", "1234567890123", "1;drop", "NaN"].map(toId)).toEqual(Array(11).fill(null));
  });

  it("takes the zero byte out of a visitor's text and leaves the rest as it is", () => {
    expect(clean("نص\0 تجريبي\0")).toBe("نص تجريبي");
    expect(clean("<b>'; --")).toBe("<b>'; --");
    expect(clean("")).toBe("");
  });

  it("a write is accepted from this site's own pages only", () => {
    expect(sameOrigin(req({ host: "app.test", origin: "http://app.test" }))).toBe(true);
    // behind the host's proxy the visitor's address is the forwarded one
    expect(sameOrigin(req({ host: "inner:3000", "x-forwarded-host": "app.test", origin: "https://app.test" }))).toBe(true);
    expect(sameOrigin(req({ host: "inner:3000", "x-forwarded-host": "app.test", origin: "http://inner:3000" }))).toBe(false);
    for (const origin of ["https://evil.example", "https://app.test.evil.example", "https://evil.example/app.test", "http://app.test:8080", "null", "not an address"])
      expect(sameOrigin(req({ host: "app.test", origin })), origin).toBe(false);
    // no Origin at all: only the browser's own word that the page belongs to the site
    expect(sameOrigin(req({ host: "app.test" }))).toBe(false);
    expect(sameOrigin(req({ host: "app.test", "sec-fetch-site": "same-origin" }))).toBe(true);
    for (const site of ["same-site", "cross-site", "none"]) expect(sameOrigin(req({ host: "app.test", "sec-fetch-site": site })), site).toBe(false);
  });

  it("knows the address the visitor sees, also behind a proxy", () => {
    expect(siteOrigin(req({ host: "app.test" }))).toBe("http://app.test");
    expect(siteOrigin(req({ host: "localhost:3000" }, "http://localhost:3000/x"))).toBe("http://localhost:3000");
    expect(siteOrigin(req({ host: "inner:3000", "x-forwarded-host": "app.test", "x-forwarded-proto": "https" }))).toBe("https://app.test");
    expect(siteOrigin(req({}, "https://app.test/auth/google?next=/a"))).toBe("https://app.test");
  });

  it("takes the first address of a forwarded list for its limits, and has a name for a visitor without one", async () => {
    request.headers = new Headers({ "x-forwarded-for": " 203.0.113.9 , 10.0.0.1" });
    expect(await clientIp()).toBe("203.0.113.9");
    request.headers = new Headers();
    expect(await clientIp()).toBe("local");
    request.headers = new Headers({ "x-forwarded-for": "" });
    expect(await clientIp()).toBe("local");
  });

  it("a refusal is a small JSON answer with its status", async () => {
    const r = bad(404, "not_found");
    expect(r.status).toBe(404);
    expect(r.headers.get("content-type")).toContain("application/json");
    expect(await r.json()).toEqual({ error: "not_found" });
  });
});

describe("numbers and templates in Arabic", () => {
  it("writes numbers in Arabic digits, and reads them back", () => {
    expect(num(7)).toBe("٧");
    expect(latin(num(2026)).replace(/\D/g, "")).toBe("2026");
    expect(num(3.7)).toBe("٤");
    expect(digits("ص 0123456789")).toBe("ص ٠١٢٣٤٥٦٧٨٩");
    expect(latin("٠١٢٣٤٥٦٧٨٩ ص 5")).toBe("0123456789 ص 5");
    expect(digits("")).toBe("");
  });

  it("fills a template, leaves text as it is given, and leaves a missing word empty", () => {
    expect(fmt("مقدمة المؤلف: {t}", { t: "النحو 2" })).toBe("مقدمة المؤلف: النحو 2");
    expect(fmt("{a}{b}{a}", { a: 1, b: "-" })).toBe("١-١");
    expect(fmt("لا نتائج لـ«{q}»", {})).toBe("لا نتائج لـ«»");
    expect(fmt("بلا متغيرات", { n: 1 })).toBe("بلا متغيرات");
    expect(fmt("{q}", { q: "{q}{n}" })).toBe("{q}{n}");
  });
});

describe("the private address of a stored PDF", () => {
  const keys = { R2_ACCOUNT_ID: "acct", R2_ACCESS_KEY_ID: "key-id", R2_SECRET_ACCESS_KEY: "secret", R2_BUCKET: "books" };
  const set = (o: Record<string, string> = keys) => Object.entries(o).forEach(([k, v]) => vi.stubEnv(k, v));
  const at = new Date("2026-12-30T01:02:03.456Z");

  it("is signed for a few minutes, for one file, without the secret in it", () => {
    set();
    const u = new URL(signedUrl("kutub/tuhfa.pdf", 300, at));
    expect(u.origin).toBe("https://acct.r2.cloudflarestorage.com");
    expect(u.pathname).toBe("/books/kutub/tuhfa.pdf");
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      "X-Amz-Algorithm": "AWS4-HMAC-SHA256", "X-Amz-Credential": "key-id/20261230/auto/s3/aws4_request", "X-Amz-Date": "20261230T010203Z",
      "X-Amz-Expires": "300", "X-Amz-SignedHeaders": "host",
    });
    expect(u.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(u.href).not.toContain("secret");
    expect(new URL(signedUrl("a.pdf")).searchParams.get("X-Amz-Expires")).toBe("300");
  });

  it("the same question gives the same signature; another file, time, length or secret gives another", () => {
    set();
    const sig = (key = "a.pdf", seconds = 300, now = at) => new URL(signedUrl(key, seconds, now)).searchParams.get("X-Amz-Signature");
    const base = sig();
    expect(sig()).toBe(base);
    expect(sig("b.pdf")).not.toBe(base);
    expect(sig("a.pdf", 60)).not.toBe(base);
    expect(sig("a.pdf", 300, new Date("2026-12-30T01:02:04Z"))).not.toBe(base);
    set({ ...keys, R2_SECRET_ACCESS_KEY: "another" });
    expect(sig()).not.toBe(base);
  });

  it("keeps Arabic names, spaces and signs inside the file's own path", () => {
    set();
    const u = new URL(signedUrl("كتب/شرح (1)!.pdf", 300, at));
    expect(u.pathname).toBe(`/books/${encodeURIComponent("كتب")}/${encodeURIComponent("شرح")}%20%281%29%21.pdf`);
    expect(decodeURIComponent(u.pathname)).toBe("/books/كتب/شرح (1)!.pdf");
    // a name cannot add a question of its own to the address
    const odd = new URL(signedUrl("a.pdf?X-Amz-Expires=999999&x=#y", 300, at));
    expect(odd.searchParams.getAll("X-Amz-Expires")).toEqual(["300"]);
    expect(odd.hash).toBe("");
  });

  it("refuses to work with a key missing", () => {
    for (const missing of Object.keys(keys)) {
      set({ ...keys, [missing]: "" });
      expect(() => signedUrl("a.pdf"), missing).toThrow("R2 is not configured");
    }
  });
});

describe("the way to Google", () => {
  it("asks for the address only, and carries two secrets that are new each time", () => {
    const a = startGoogle("https://app.test/auth/callback");
    const b = startGoogle("https://app.test/auth/callback");
    const q = new URL(a.url).searchParams;
    expect(Object.fromEntries(q)).toMatchObject({ redirect_uri: "https://app.test/auth/callback", response_type: "code", scope: "openid email", state: a.state, code_challenge_method: "S256", prompt: "select_account" });
    // the page's address carries the challenge, never the secret that answers it
    expect(q.get("code_challenge")).toBe(createHash("sha256").update(a.verifier).digest("base64url"));
    expect(a.url).not.toContain(a.verifier);
    for (const secret of [a.state, a.verifier, b.state, b.verifier]) expect(secret).toMatch(/^[\w-]{43}$/);
    expect(new Set([a.state, a.verifier, b.state, b.verifier]).size).toBe(4);
  });
});
