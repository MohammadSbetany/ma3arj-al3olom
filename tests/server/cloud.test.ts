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
  getUser: vi.fn(async () => ({ data: { user: { id: ID } as { id: string } | null } })), signInWithOtp: vi.fn<(o: object) => Promise<Result>>(async () => ({ error: null })),
  signInWithOAuth: vi.fn<(o: object) => Promise<Result & { data: { url: string | null } }>>(async () => ({ data: { url: "https://accounts.google.com/x" }, error: null })),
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
    await asService((q) => q("update profiles set display_name = 'سحابي' where user_id = $1 and display_name <> 'خطأ'", [ID]));
    const { getUser, localSignIn } = await import("@/lib/auth");
    expect(await getUser()).toEqual({ id: ID, name: "سحابي" });
    await expect(localSignIn("x")).rejects.toThrow("disabled");
    auth.getUser.mockResolvedValueOnce({ data: { user: null } });
    expect(await getUser()).toBeNull();
  });
});

describe("signing in with Supabase", () => {
  it("sends the email link and Google's page back to this site", async () => {
    const { signInEmail, signInGoogle } = await import("@/app/actions");
    await expect(signInEmail(form({ email: "a@b.c", next: "/account" }))).rejects.toThrow("/login?sent=1");
    expect(auth.signInWithOtp.mock.calls[0][0]).toEqual({ email: "a@b.c", options: { emailRedirectTo: "https://app.test/auth/callback?next=%2Faccount" } });
    auth.signInWithOtp.mockResolvedValueOnce({ error: {} });
    await expect(signInEmail(form({ email: "a@b.c" }))).rejects.toThrow("/login?failed=1");
    await expect(signInGoogle(form({}))).rejects.toThrow("REDIRECT https://accounts.google.com/x");
    auth.signInWithOAuth.mockResolvedValueOnce({ data: { url: null }, error: null });
    await expect(signInGoogle(form({}))).rejects.toThrow("/login?failed=1");
  });
  it("finishes on the callback, and never redirects to another site", async () => {
    const { GET } = await import("@/app/auth/callback/route");
    const to = async (q: string) => (await GET(new Request(`https://app.test/auth/callback${q}`))).headers.get("location");
    expect(await to("?code=1&next=/account")).toBe("https://app.test/account");
    expect(await to("?code=1&next=//evil.example")).toBe("https://app.test/");
    expect(await to("?code=1")).toBe("https://app.test/");
    expect(await to("")).toBe("https://app.test/login?failed=1");
    auth.exchangeCodeForSession.mockResolvedValueOnce({ error: {} });
    expect(await to("?code=1")).toBe("https://app.test/login?failed=1");
  });
  it("shows email and Google on the login page", async () => {
    auth.getUser.mockResolvedValueOnce({ data: { user: null } });
    const { default: Login } = await import("@/app/(public)/login/page");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const h = renderToStaticMarkup(await Login({ searchParams: Promise.resolve({}) }));
    for (const t of [m.login.google, m.login.sendLink, m.login.why]) expect(h).toContain(t);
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
  it("reads and writes the session cookies", async () => {
    const { supabaseServer } = await import("@/lib/supabase");
    await supabaseServer();
    jar.setAll([{ name: "s", value: "1", options: {} }]);
    expect(jar.getAll()).toEqual([{ name: "s", value: "1" }]);
    const set = vi.spyOn(request.cookies, "set").mockImplementation(() => { throw new Error("read only"); });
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
    expect(csp).toContain("connect-src 'self' https://x.supabase.co");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
    expect(jar.getAll()).toEqual([{ name: "a", value: "1" }]);
    auth.getUser.mockImplementationOnce(async () => {
      jar.setAll([{ name: "s", value: "2", options: { path: "/" } }]);
      return { data: { user: null } };
    });
    expect((await visit()).cookies.get("s")?.value).toBe("2");
  });
  it("uses a new nonce each time, and no Supabase locally", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.resetModules();
    const [a, b] = [(await visit()).headers.get("content-security-policy")!, (await visit()).headers.get("content-security-policy")!];
    expect(a).not.toBe(b);
    expect(a).not.toContain("supabase");
  });
});

describe("configuration", () => {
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
