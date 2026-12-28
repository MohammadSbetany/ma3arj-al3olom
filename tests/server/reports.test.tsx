import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { closeReport } from "@/app/actions";
import { POST as report } from "@/app/api/reports/route";
import Layout from "@/app/layout";
import { m } from "@/lib/i18n";
import { openReports } from "@/lib/reports";
import { request } from "../request";
import { form, LINKED, one, post, signIn, withDatabase } from "./helpers";

withDatabase();
beforeEach(() => vi.stubEnv("ADMIN_EMAILS", "someone@gmail.com, Malik@gmail.com"));
const page = async () => renderToStaticMarkup(await Layout({ children: "محتوى" }));
const open = () => one<{ n: number }>("select count(*)::int n from reports where resolved_at is null");

describe("the owner's bar of reports", () => {
  it("shows the open reports to the owner alone, and only the owner can close one", async () => {
    await signIn("malik");
    const quiet = await page();
    expect(quiet).toContain(m.reports.none);
    expect(quiet).not.toContain(m.reports.show);
    request.cookies.clear();
    const lesson = await one<{ id: number; title: string }>("select id, title from lessons where available limit 1");
    const book = await one<{ id: number; title: string }>("select id, title from resources where slug = $1", [LINKED]);
    await report(post("/api/reports", { kind: "text_error", resourceId: book.id, body: "<b>العنوان</b> خطأ" }));
    await report(post("/api/reports", { kind: "broken_video", lessonId: lesson.id }));
    const { id } = await one<{ id: number }>("select id from reports where resource_id = $1", [book.id]);

    for (const who of [null, "learner"]) {
      if (who) await signIn(who);
      const h = await page();
      expect(h).not.toContain(m.reports.show);
      expect(h).not.toContain(m.reports.none);
      expect(h).not.toContain("العنوان&lt;");
      expect(await openReports()).toBeNull();
      await closeReport(form({ id: String(id) }));
      expect((await open()).n).toBe(2);
    }

    await signIn("malik");
    const h = await page();
    expect(h).toContain("بلاغات عن أخطاء (٢)");
    expect(h).toContain(`href="/learn/lesson/${lesson.id}"`);
    expect(h).toContain(`href="/learn/book/${LINKED}"`);
    expect(h).toContain("&lt;b&gt;العنوان&lt;/b&gt; خطأ");
    await closeReport(form({ id: "x" }));
    await closeReport(form({ id: String(id) }));
    expect((await openReports())?.map((r) => r.lesson_id)).toEqual([lesson.id]);
    expect(await one("select resolved_at is not null closed from reports where id = $1", [id])).toEqual({ closed: true });
  });
  it("counts visits on the real site only, and never the owner's", async () => {
    expect(await page()).not.toContain("umami");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.resetModules();
    const { default: Real } = await import("@/app/layout");
    const real = async () => renderToStaticMarkup(await Real({ children: "محتوى" }));
    const h = await real();
    expect(h).toContain('src="https://cloud.umami.is/script.js"');
    for (const kept of ["data-exclude-search", "data-exclude-hash", "data-do-not-track"]) expect(h).toContain(`${kept}="true"`);
    await signIn("malik");
    expect(await real()).not.toContain("umami");
  });
  it("shows it to nobody when no owner is named", async () => {
    vi.stubEnv("ADMIN_EMAILS", "");
    await signIn("malik");
    expect(await openReports()).toBeNull();
  });
});
