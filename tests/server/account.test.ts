import { afterEach, describe, expect, it, vi } from "vitest";
import { deleteAccount, saveName, signOut } from "@/app/actions";
import { GET as callback } from "@/app/auth/callback/route";
import { GET as start } from "@/app/auth/google/route";
import { getUser, localAccount } from "@/lib/auth";
import { m } from "@/lib/i18n";
import { request } from "../request";
import { form, get, one, signIn, withDatabase } from "./helpers";

vi.mock("@/lib/env", async (load) => ({
  ...(await load<object>()), canLogin: true, hasGoogle: true,
  google: { id: "my-app", secret: "s", authUrl: "https://accounts.google.com/auth", tokenUrl: "https://google.test/token" },
}));
withDatabase();
afterEach(() => vi.unstubAllGlobals());

const claims = { iss: "https://accounts.google.com", aud: "my-app", exp: 4e9, email: "Talib@gmail.com", email_verified: true };
const token = (c: object) => Response.json({ id_token: `a.${Buffer.from(JSON.stringify(c)).toString("base64url")}.b` });
const place = (r: Response) => r.headers.get("location")!;
type Login = { next?: string; answer?: () => Response | Promise<Response>; state?: string; code?: string };
/** Presses the button, and returns with what Google answers. */
async function login({ next = "", answer = () => token(claims), state, code = "c0de" }: Login = {}) {
  const asked = new URL(place(await start(get(`/auth/google?next=${encodeURIComponent(next)}`))));
  const sent = vi.fn<(url: string, init: { body: URLSearchParams }) => Promise<Response>>(async () => answer());
  vi.stubGlobal("fetch", sent);
  const back = place(await callback(get(`/auth/callback?code=${code}&state=${state ?? asked.searchParams.get("state")}`)));
  return { asked, sent, back };
}

describe("logging in with Google on this computer", () => {
  it("makes the account at the first login, waits for a name, and finds it again", async () => {
    const { asked, sent, back } = await login({ next: "/account" });
    expect(asked.origin).toBe("https://accounts.google.com");
    expect(Object.fromEntries(asked.searchParams)).toMatchObject({ client_id: "my-app", redirect_uri: "http://app.test/auth/callback", scope: "openid email", code_challenge_method: "S256" });
    expect(Object.fromEntries(sent.mock.calls[0][1].body)).toMatchObject({ code: "c0de", client_secret: "s", redirect_uri: "http://app.test/auth/callback" });
    expect(back).toBe("http://app.test/account");
    expect(request.cookies.has("maarij_google")).toBe(false);
    const user = await getUser();
    expect(user).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), name: null });
    await saveName(form({ name: " طالب علم " }));
    request.cookies.clear();
    await login();
    expect(await getUser()).toEqual({ id: user!.id, name: "طالب علم" });
  });
  it("never leaves the site", async () => {
    for (const next of ["//evil.example", "/\\evil.example", "https://evil.example", "", "/\t/evil.example", "/\n/evil.example", "/\r/evil.example", "/\t\\evil.example",
      "/\\/evil.example", "/.//evil.example", "/x/..//evil.example", "/%2e//evil.example", "/./\\evil.example"])
      expect((await login({ next })).back, JSON.stringify(next)).toBe("http://app.test/");
    // an encoded sign is a part of a page's name on this site, and stays one
    for (const next of ["/%09/evil.example", "/%2F%2Fevil.example", "/%5Cevil.example", "/account?to=//evil.example#//evil.example"])
      expect((await login({ next })).back, next).toBe(`http://app.test${next}`);
  });
  it("takes the site's address from the request itself, not from headers that a visitor can write", async () => {
    const forged = { "x-forwarded-host": "evil.example", "x-forwarded-proto": "https" };
    const go = await start(get("/auth/google?next=/account", forged));
    expect(new URL(place(go)).searchParams.get("redirect_uri")).toBe("http://app.test/auth/callback");
    const sent = vi.fn<(url: string, init: { body: URLSearchParams }) => Promise<Response>>(async () => token(claims));
    vi.stubGlobal("fetch", sent);
    expect(place(await callback(get(`/auth/callback?code=c0de&state=${new URL(place(go)).searchParams.get("state")}`, forged)))).toBe("http://app.test/account");
    expect(sent.mock.calls[0][1].body.get("redirect_uri")).toBe("http://app.test/auth/callback");
    expect(place(await callback(get("/auth/callback", forged)))).toBe("http://app.test/login?failed=1");
  });
  it("no answer of the two login addresses may be kept by a browser or by a cache on the way", async () => {
    const answers: Response[] = [];
    const go = await start(get("/auth/google?next=/account"));
    vi.stubGlobal("fetch", vi.fn(async () => token(claims)));
    answers.push(go, await callback(get(`/auth/callback?code=c0de&state=${new URL(place(go)).searchParams.get("state")}`)));
    expect(place(answers[1])).toBe("http://app.test/account");
    answers.push(await callback(get("/auth/callback")), await callback(get("/auth/callback?code=1&state=1")));
    for (const r of answers) expect([r.status, r.headers.get("cache-control")], place(r)).toEqual([307, "no-store"]);
  });
  it("refuses an answer that is not for this browser, this app or a confirmed address", async () => {
    const no = "http://app.test/login?failed=1";
    expect((await login({ state: "other" })).back).toBe(no);
    expect((await login({ code: "" })).back).toBe(no);
    for (const wrong of [{ aud: "another-app" }, { iss: "https://evil.example" }, { exp: 1 }, { email_verified: false }, { email: "x" }])
      expect((await login({ answer: () => token({ ...claims, ...wrong }) })).back, JSON.stringify(wrong)).toBe(no);
    expect((await login({ answer: () => new Response("", { status: 400 }) })).back).toBe(no);
    expect((await login({ answer: () => Promise.reject(new Error("offline")) })).back).toBe(no);
    request.cookies.clear();
    expect(place(await callback(get("/auth/callback?code=1&state=1")))).toBe(no);
    expect(await getUser()).toBeNull();
  });
  it("one address is one account, and a name is never emptied", async () => {
    expect(await localAccount("A@gmail.com")).toBe(await localAccount("a@gmail.com"));
    await signIn("زائر");
    await saveName(form({ name: "اسم جديد" }));
    for (const name of [" ", "ا"]) await saveName(form({ name }));
    expect((await getUser())?.name).toBe("اسم جديد");
  });
});

it("a damaged login cookie is a failed login, not a server error", async () => {
  for (const kept of ["xx", "{}", "[]", "null"]) {
    request.cookies.set("maarij_google", kept);
    expect(place(await callback(get("/auth/callback?code=c")))).toContain("/login?failed=1");
    request.cookies.set("maarij_google", kept);
    expect(place(await callback(get("/auth/callback?code=c&state=undefined")))).toContain("/login?failed=1");
  }
});

describe("leaving", () => {
  it("signs out", async () => {
    await signIn("خارج");
    await expect(signOut()).rejects.toThrow(/^REDIRECT \/$/);
    expect(await getUser()).toBeNull();
    await saveName(form({ name: "اسم" }));
  });
  it("treats a forged cookie as a guest", async () => {
    for (const v of ["x", "-".repeat(36), "00000000-0000-4000-8000-000000000000"]) {
      request.cookies.set("maarij_local_user", v);
      expect(await getUser()).toBeNull();
    }
  });
  it("deletes the account only after the word is typed", async () => {
    await expect(deleteAccount(form({}))).rejects.toThrow("REDIRECT /login");
    const id = await signIn("راحل");
    const there = () => one<{ n: number }>("select count(*)::int n from auth.users where id = $1", [id]);
    await expect(deleteAccount(form({ confirm: "لا" }))).rejects.toThrow("REDIRECT /account");
    expect(await there()).toEqual({ n: 1 });
    await expect(deleteAccount(form({ confirm: m.account.deleteWord }))).rejects.toThrow(/^REDIRECT \/$/);
    expect(await there()).toEqual({ n: 0 });
    expect(request.cookies.size).toBe(0);
  });
});
