import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as report } from "@/app/api/reports/route";
import { asService } from "@/lib/db";
import { m } from "@/lib/i18n";
import { LINKED, one, post, withDatabase } from "./helpers";

withDatabase();
const sent = vi.fn<(url: string, init: { headers: Record<string, string>; body: string }) => Promise<Response>>();
beforeEach(async () => {
  await asService((q) => q("delete from reports"));
  vi.stubEnv("ADMIN_EMAILS", "malik@gmail.com, second@gmail.com");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  sent.mockReset().mockImplementation(async () => Response.json({ id: "1" }));
  vi.stubGlobal("fetch", sent);
});
const send = async (b: object) => {
  const r = await report(post("/api/reports", b));
  await new Promise((done) => setTimeout(done, 50));
  return r.status;
};
const mail = (n = 0) => JSON.parse(sent.mock.calls[n][1].body) as { from: string; to: string[]; subject: string; text: string };

describe("a new report by mail", () => {
  it("reaches the owner alone, with the page it is about", async () => {
    const book = await one<{ id: number; title: string }>("select id, title from resources where slug = $1", [LINKED]);
    expect(await send({ kind: "text_error", resourceId: book.id, body: "العنوان خطأ" })).toBe(201);
    expect(sent).toHaveBeenCalledOnce();
    expect(sent.mock.calls[0][0]).toBe("https://api.resend.com/emails");
    expect(sent.mock.calls[0][1].headers.authorization).toBe("Bearer re_test");
    expect(mail()).toMatchObject({ to: ["malik@gmail.com"], subject: "بلاغ جديد: خطأ في النص" });
    for (const part of [book.title, `/learn/book/${LINKED}`, "العنوان خطأ", m.reports.mailClose]) expect(mail().text).toContain(part);
    expect(await send({ kind: "other", body: "سؤال" })).toBe(201);
    expect(mail(1).text).toBe(`${m.report.other}\n\nسؤال\n\n${m.reports.mailClose}`);
  });
  it("sends one mail for one broken video, and at most twenty a day", async () => {
    const { id } = await one<{ id: number }>("select id from lessons where available limit 1");
    await send({ kind: "broken_video", lessonId: id });
    await send({ kind: "broken_video", lessonId: id });
    expect(sent).toHaveBeenCalledOnce();
    expect(mail().text).toContain(`/learn/lesson/${id}`);
    await asService((q) => q("insert into reports (kind, body) select 'other', 'كثير' from generate_series(1, 18)"));
    await send({ kind: "other", body: "العشرون" });
    expect(mail(1).text).toContain(m.reports.mailLast);
    expect(await send({ kind: "other", body: "بعدها" })).toBe(201);
    expect(sent).toHaveBeenCalledTimes(2);
  });
  it("never loses the report when the mail fails, and never logs what was written", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    sent.mockRejectedValueOnce(new Error("offline"));
    expect(await send({ kind: "other", body: "أول" })).toBe(201);
    sent.mockResolvedValueOnce(new Response("", { status: 403 }));
    expect(await send({ kind: "other", body: "ثان" })).toBe(201);
    expect(log).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/أول|ثان|re_test|malik/);
    expect((await one<{ n: number }>("select count(*)::int n from reports")).n).toBe(2);
  });
  it("is off without a key or an owner", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    await send({ kind: "other", body: "س" });
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("ADMIN_EMAILS", "");
    await send({ kind: "other", body: "س" });
    expect(sent).not.toHaveBeenCalled();
  });
});
