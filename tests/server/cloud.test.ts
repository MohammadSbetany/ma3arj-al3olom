/** The same app with Supabase and a real Postgres connection, both imitated here. */
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { openLocal } from "@/lib/db/local";
import { m } from "@/lib/i18n";
import { request } from "../request";

const ID = "11111111-1111-4111-8111-111111111111";
type Result = { error: object | null };
const auth = {
  getClaims: vi.fn(async () => ({ data: { claims: { sub: ID } } as { claims: { sub: string; email?: string; app_metadata?: object; user_metadata?: object } } | null })),
  signInWithOAuth: vi.fn<(o: object) => Promise<Result & { data: { url: string | null } }>>(async () => ({ data: { url: "https://accounts.google.com/x" }, error: null })),
  signInWithIdToken: vi.fn<(o: object) => Promise<Result>>(async () => ({ error: null })),
  exchangeCodeForSession: vi.fn<(code: string) => Promise<Result>>(async () => ({ error: null })), signOut: vi.fn(async () => {}),
  admin: { deleteUser: vi.fn<(id: string) => Promise<Result>>(async () => ({ error: null })) },
};
type Jar = { getAll(): unknown[]; setAll(l: { name: string; value: string; options: object }[]): void };
let jar: Jar;
vi.mock("@supabase/ssr", () => ({ createServerClient: (_u: string, _k: string, o: { cookies: Jar }) => ((jar = o.cookies), { auth }) }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth }) }));

const PORT = 54_329;
let local: Awaited<ReturnType<typeof openLocal>>;
let server: PGLiteSocketServer;
const cloud = () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  vi.stubEnv("DATABASE_URL", `postgres://postgres@127.0.0.1:${PORT}/postgres?sslmode=disable`);
};
beforeAll(async () => {
  local = await openLocal(null);
  await local.db.query("insert into auth.users (id, email) values ($1, 'cloud@test')", [ID]);
  server = new PGLiteSocketServer({ db: local.db, port: PORT, host: "127.0.0.1", maxConnections: 5 });
  await server.start();
});
afterAll(async () => {
  await (await (globalThis as unknown as { __maarijDb?: Promise<{ close(): Promise<void> }> }).__maarijDb)?.close();
  await server.stop();
  await local.close();
});
beforeEach(() => {
  cloud();
  vi.resetModules();
  request.cookies.clear();
  request.headers = new Headers({ host: "app.test", "x-forwarded-proto": "https" });
});
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe("Postgres over the network", () => {
  it("applies the visitor's role, commits, and rolls back on an error", async () => {
    const { asService, asVisitor } = await import("@/lib/db");
    expect(typeof (await asVisitor(null, (q) => q<{ n: number }>("select count(*) n from sciences")))[0].n).toBe("number");
    await expect(asVisitor(null, (q) => q("select * from notes"))).rejects.toThrow(/permission denied/);
    await expect(asService(async (q) => {
      await q("update profiles set display_name = 'خطأ' where user_id = $1", [ID]);
      throw new Error("stop");
    })).rejects.toThrow("stop");
    await asService((q) => q("update profiles set display_name = 'سحابي' where user_id = $1 and display_name is distinct from 'خطأ'", [ID]));
    const { getUser, localAccount } = await import("@/lib/auth");
    expect(await getUser()).toEqual({ id: ID, name: "سحابي" });
    await expect(localAccount("x")).rejects.toThrow("disabled");
    auth.getClaims.mockResolvedValueOnce({ data: null });
    expect(await getUser()).toBeNull();
    // the pass is still valid for a while after an account is deleted, but the account is not there any more
    auth.getClaims.mockResolvedValueOnce({ data: { claims: { sub: "22222222-2222-4222-8222-222222222222" } } });
    expect(await getUser()).toBeNull();
  });
  it("writes a choice's options as one list, the same way as the local database", async () => {
    const { asService, asVisitor } = await import("@/lib/db");
    const { saveEntries } = await import("@/lib/user-progress");
    const [g] = await asService((q) => q<{ id: number; no: number }>("select i.group_id id, i.option_no no from items i join step_groups g on g.id = i.group_id where g.rule = 'choose' order by i.id limit 1"));
    expect(await saveEntries(ID, [{ type: "choice", id: Number(g.id), options: [g.no, 99, g.no] }])).toBe(1);
    expect(await asVisitor(ID, (q) => q("select option_no from option_choices"))).toEqual([{ option_no: g.no }]);
    expect(await saveEntries(ID, [{ type: "choice", id: Number(g.id), options: [] }])).toBe(1);
    expect(await asVisitor(ID, (q) => q("select option_no from option_choices"))).toEqual([]);
  });
  it("knows the owner by an address that Google confirmed, and by nothing the learner can write", async () => {
    vi.stubEnv("ADMIN_EMAILS", "cloud@test");
    const { isAdmin } = await import("@/lib/auth");
    const as = async (c: object) => {
      auth.getClaims.mockResolvedValue({ data: { claims: { sub: ID, ...c } } });
      return isAdmin();
    };
    const byGoogle = { app_metadata: { providers: ["google"] } };
    expect(await as({ email: "Cloud@test", ...byGoogle })).toBe(true);
    expect(await as({ email: "other@test", ...byGoogle })).toBe(false);
    expect(await as({ email: "cloud@test", app_metadata: { providers: ["email"] } })).toBe(false);
    expect(await as({ user_metadata: { email: "cloud@test" }, ...byGoogle })).toBe(false);
    auth.getClaims.mockReset().mockImplementation(async () => ({ data: { claims: { sub: ID } } }));
  });
  it("encrypts the way to another machine, and checks its certificate when given", async () => {
    const pools: { ssl?: unknown; max: number }[] = [];
    vi.doMock("pg", () => ({ default: { types: { setTypeParser() {} }, Pool: class { constructor(o: { max: number }) { pools.push(o); } on() {} } } }));
    const open = async (env: Record<string, string>) => {
      for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
      vi.resetModules();
      await (await import("@/lib/db/remote")).openRemote();
      return pools.at(-1)!;
    };
    expect(await open({ DATABASE_URL: "postgres://u:p@db.example:6543/postgres" })).toMatchObject({ max: 5, ssl: { rejectUnauthorized: false } });
    expect(await open({ DATABASE_CA_CERT: "a\\nb", DATABASE_POOL: "8" })).toMatchObject({ max: 8, ssl: { ca: "a\nb" } });
    expect((await open({ DATABASE_URL: "postgres://u:p@127.0.0.1:5432/x" })).ssl).toBeUndefined();
    vi.doUnmock("pg");
  });
});

describe("signing in with Supabase", () => {
  it("sends the learner to Google, which returns to this site", async () => {
    const { GET } = await import("@/app/auth/google/route");
    const to = async (q = "") => {
      const r = await GET(new Request(`https://app.test/auth/google${q}`));
      expect(r.headers.get("cache-control")).toBe("no-store");
      return r.headers.get("location");
    };
    expect(await to("?next=/account")).toBe("https://accounts.google.com/x");
    expect(auth.signInWithOAuth.mock.calls[0][0]).toEqual({ provider: "google", options: { redirectTo: "https://app.test/auth/callback?next=%2Faccount" } });
    auth.signInWithOAuth.mockResolvedValueOnce({ data: { url: null }, error: null });
    expect(await to()).toBe("https://app.test/login?failed=1");
  });
  it("finishes on the callback, and never redirects to another site", async () => {
    const { GET } = await import("@/app/auth/callback/route");
    const to = async (q: string) => (await GET(new Request(`https://app.test/auth/callback${q}`))).headers.get("location");
    expect(await to("?code=1&next=/account")).toBe("https://app.test/account");
    for (const next of ["//evil.example", "/%09/evil.example", "/%0A%5Cevil.example", "/.//evil.example"]) expect(await to(`?code=1&next=${next}`), next).toBe("https://app.test/");
    expect(await to("?code=1")).toBe("https://app.test/");
    expect(await to("")).toBe("https://app.test/login?failed=1");
    auth.exchangeCodeForSession.mockResolvedValueOnce({ error: {} });
    expect(await to("?code=1")).toBe("https://app.test/login?failed=1");
  });
  it("lets Google return to this site when the site has Google's keys, and hands the proof to Supabase", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "my-app");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "s");
    const { GET: start } = await import("@/app/auth/google/route");
    const { GET: callback } = await import("@/app/auth/callback/route");
    const claims = { iss: "https://accounts.google.com", aud: "my-app", exp: 4e9, email: "cloud@test.com", email_verified: true };
    const id_token = `a.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.b`;
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ id_token, access_token: "acc" })));
    auth.signInWithOAuth.mockClear();
    const round = async (state?: string) => {
      const asked = new URL((await start(new Request("https://app.test/auth/google?next=/account"))).headers.get("location")!);
      expect([asked.host, asked.searchParams.get("redirect_uri")]).toEqual(["accounts.google.com", "https://app.test/auth/callback"]);
      return (await callback(new Request(`https://app.test/auth/callback?code=1&state=${state ?? asked.searchParams.get("state")}`))).headers.get("location");
    };
    expect(await round()).toBe("https://app.test/account");
    expect(auth.signInWithIdToken).toHaveBeenCalledExactlyOnceWith({ provider: "google", token: id_token, access_token: "acc" });
    expect(auth.signInWithOAuth).not.toHaveBeenCalled();
    expect(request.cookies.has("maarij_local_user")).toBe(false);
    expect(await round("other")).toBe("https://app.test/login?failed=1");
    expect(auth.signInWithIdToken).toHaveBeenCalledOnce();
    auth.signInWithIdToken.mockResolvedValueOnce({ error: {} });
    expect(await round()).toBe("https://app.test/login?failed=1");
  });
  it("shows only Google on the login page", async () => {
    auth.getClaims.mockResolvedValueOnce({ data: null });
    const { default: Login } = await import("@/app/(public)/login/page");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const h = renderToStaticMarkup(await Login({ searchParams: Promise.resolve({}) }));
    for (const t of [m.login.google, m.login.why, m.login.guest]) expect(h).toContain(t);
    expect(h).not.toContain("<input");
  });
  it("signs out and deletes through Supabase", async () => {
    const { deleteAccount, signOut } = await import("@/app/actions");
    await expect(signOut()).rejects.toThrow("REDIRECT /");
    expect(auth.signOut).toHaveBeenCalled();
    auth.admin.deleteUser.mockResolvedValueOnce({ error: {} });
    await expect(deleteAccount(form({ confirm: m.account.deleteWord }))).rejects.toThrow("account deletion failed");
    await expect(deleteAccount(form({ confirm: m.account.deleteWord }))).rejects.toThrow("REDIRECT /");
    expect(auth.admin.deleteUser).toHaveBeenLastCalledWith(ID);
  });
  it("reads and writes the session cookies, which no script in a page can read", async () => {
    const set = vi.spyOn(request.cookies, "set");
    // what @supabase/ssr itself asks for
    const options = { path: "/", sameSite: "lax", httpOnly: false, maxAge: 34_560_000 };
    // a developer's own computer has no https, whatever a header says
    await (await import("@/lib/supabase")).supabaseServer();
    jar.setAll([{ name: "s", value: "1", options }]);
    expect(set).toHaveBeenLastCalledWith("s", "1", { ...options, httpOnly: true, secure: false });
    vi.stubEnv("VERCEL", "1");
    vi.resetModules();
    const { supabaseServer } = await import("@/lib/supabase");
    await supabaseServer();
    jar.setAll([{ name: "s", value: "1", options }]);
    expect(jar.getAll()).toEqual([{ name: "s", value: "1" }]);
    expect(set).toHaveBeenLastCalledWith("s", "1", { ...options, httpOnly: true, secure: true });
    set.mockImplementation(() => { throw new Error("read only"); });
    expect(() => jar.setAll([{ name: "s", value: "2", options: {} }])).not.toThrow();
    set.mockRestore();
  });
});

describe("the security policy on every response", () => {
  const visit = async () => (await import("@/proxy")).proxy(new NextRequest("https://app.test/", { headers: { cookie: "a=1" } }));
  it("refreshes the session and allows only the needed sites", async () => {
    const wait = visit();
    const res = await wait;
    const csp = res.headers.get("content-security-policy")!;
    expect(csp).toContain("connect-src 'self';");
    expect(csp).not.toContain("supabase");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
    expect(jar.getAll()).toEqual([{ name: "a", value: "1" }]);
    const renewed = () => auth.getClaims.mockImplementationOnce(async () => {
      jar.setAll([{ name: "s", value: "2", options: { path: "/", httpOnly: false } }]);
      return { data: null };
    });
    renewed();
    // the renewed session is hidden from the page's scripts; a developer's own computer has no https, whatever a header says
    const { proxy } = await import("@/proxy");
    expect((await proxy(new NextRequest("http://localhost:3000/", { headers: { "x-forwarded-proto": "https" } }))).cookies.get("s")).toMatchObject({ value: "2", path: "/", httpOnly: true, secure: false });
    // on the real site it is sent over https only
    vi.stubEnv("VERCEL", "1");
    vi.resetModules();
    renewed();
    expect((await visit()).cookies.get("s")).toMatchObject({ value: "2", path: "/", httpOnly: true, secure: true });
  });
  it("uses a new nonce each time, and no Supabase locally", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.resetModules();
    const [a, b] = [(await visit()).headers.get("content-security-policy")!, (await visit()).headers.get("content-security-policy")!];
    expect(a).not.toBe(b);
    expect(a).not.toContain("supabase");
    expect(a).not.toContain("umami");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.resetModules();
    expect((await visit()).headers.get("content-security-policy")).toContain("connect-src 'self' https://gateway.umami.is;");
  });
  it("renews the local session when a page is opened, and at no other time", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.resetModules();
    const { proxy } = await import("@/proxy");
    const go = async (headers: Record<string, string>, method = "GET") => (await proxy(new NextRequest("https://app.test/", { method, headers }))).cookies.get("maarij_local_user");
    const cookie = "maarij_local_user=abc";
    expect(await go({ cookie, "sec-fetch-dest": "document" })).toMatchObject({ value: "abc", httpOnly: true, maxAge: 34_560_000 });
    for (const other of [go({ cookie, "sec-fetch-dest": "empty" }), go({ cookie, "sec-fetch-dest": "document" }, "POST"), go({ "sec-fetch-dest": "document" })]) expect(await other).toBeUndefined();
  });
});

describe("configuration", () => {
  it("lets a test stand in for Google, but never on the real site", async () => {
    vi.stubEnv("GOOGLE_AUTH_URL", "http://127.0.0.1:1/auth");
    vi.stubEnv("GOOGLE_TOKEN_URL", "http://127.0.0.1:1/token");
    expect((await import("@/lib/env")).google).toMatchObject({ authUrl: "http://127.0.0.1:1/auth", tokenUrl: "http://127.0.0.1:1/token" });
    vi.stubEnv("VERCEL", "1");
    vi.resetModules();
    expect((await import("@/lib/env")).google).toMatchObject({ authUrl: "https://accounts.google.com/o/oauth2/v2/auth", tokenUrl: "https://oauth2.googleapis.com/token" });
  });
  it("believes the headers of a proxy on Vercel alone", async () => {
    expect((await import("@/lib/env")).trustForwarded).toBe(false);
    vi.stubEnv("VERCEL", "1");
    vi.resetModules();
    expect((await import("@/lib/env")).trustForwarded).toBe(true);
  });
  it("refuses half a configuration, and local mode on a public host", async () => {
    vi.stubEnv("DATABASE_URL", "");
    expect((await import("@/lib/env")).assertConfigured).toThrow(/Incomplete/);
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("VERCEL", "1");
    const env = await import("@/lib/env");
    expect(env.isLocalMode).toBe(false);
    expect(env.assertConfigured).toThrow(/Incomplete/);
    expect(await (await import("@/lib/auth")).getUser()).toBeNull();
    const g = globalThis as unknown as { __maarijDb?: Promise<unknown> };
    const keep = g.__maarijDb;
    g.__maarijDb = undefined;
    await expect((await import("@/lib/db")).asService(async () => 1)).rejects.toThrow(/Incomplete/);
    expect(g.__maarijDb).toBeUndefined();
    g.__maarijDb = keep;
  });
});

describe("error reports", () => {
  const init = vi.fn();
  const capture = vi.fn();
  vi.doMock("@sentry/nextjs", () => ({ init, captureRequestError: capture }));
  it("are off without an address, and never carry a question", async () => {
    const { onRequestError, register } = await import("@/instrumentation");
    const args = [new Error("x"), {}, {}] as unknown as Parameters<typeof onRequestError>;
    await register();
    await onRequestError(...args);
    expect(init).not.toHaveBeenCalled();
    vi.stubEnv("SENTRY_DSN", "https://x@sentry.test/1");
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    await register();
    await onRequestError(...args);
    expect(capture).toHaveBeenCalled();
    const o = init.mock.calls[0][0];
    expect(o.beforeSend({ user: { id: 1 }, request: { method: "GET", url: "https://a/search?q=سؤال", data: "سؤال" } })).toEqual({ request: { method: "GET", url: "https://a/search" } });
    expect(o.beforeBreadcrumb()).toBeNull();
  });
});
