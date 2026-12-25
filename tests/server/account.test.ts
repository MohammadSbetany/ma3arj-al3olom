import { describe, expect, it } from "vitest";
import { deleteAccount, saveName, signInEmail, signInGoogle, signInLocal, signOut } from "@/app/actions";
import { getUser, LOCAL_COOKIE } from "@/lib/auth";
import { m } from "@/lib/i18n";
import { request } from "../request";
import { form, one, signIn, withDatabase } from "./helpers";

withDatabase();
const enter = (name: string, next = "") => signInLocal(form({ name, next }));

describe("signing in on this computer", () => {
  it("remembers the learner and goes where they were going", async () => {
    await expect(enter("طالب علم", "/account")).rejects.toThrow("REDIRECT /account");
    expect(request.cookies.get(LOCAL_COOKIE)).toMatch(/^[0-9a-f-]{36}$/);
    expect(await getUser()).toMatchObject({ name: "طالب علم" });
  });
  it("never leaves the site", async () => {
    for (const next of ["//evil.example", "/\\evil.example", "https://evil.example", ""]) await expect(enter("طالب علم", next)).rejects.toThrow(/^REDIRECT \/$/);
  });
  it("the same name is the same account, and a changed name is kept", async () => {
    const id = await signIn("زائر");
    await saveName(form({ name: "اسم جديد" }));
    expect(await signIn("زائر")).toBe(id);
    expect((await getUser())?.name).toBe("اسم جديد");
    await saveName(form({ name: " " }));
    expect((await getUser())?.name).toBeNull();
  });
  it("refuses a name that is too short, and email or Google without Supabase", async () => {
    await expect(enter("ا")).rejects.toThrow("/login?failed=1");
    await expect(signInEmail(form({}))).rejects.toThrow("/login?failed=1");
    await expect(signInGoogle(form({}))).rejects.toThrow("/login?failed=1");
  });
});

describe("leaving", () => {
  it("signs out", async () => {
    await signIn("خارج");
    await expect(signOut()).rejects.toThrow(/^REDIRECT \/$/);
    expect(await getUser()).toBeNull();
    await saveName(form({ name: "x" }));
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
