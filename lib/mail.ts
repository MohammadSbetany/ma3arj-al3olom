import "server-only";
import { asService } from "./db";
import { fmt, m } from "./i18n";
import type { Report } from "./reports";

/**
 * Nobody can fill the owner's inbox: at most 20 mails a day, and further reports of the day wait in the bar.
 * The day's first 15 reports are mailed whoever sent them. The other 5 mails are kept for learners with an account,
 * so that junk from guests cannot silence a real report.
 */
const FOR_ALL = 15;
const FOR_ACCOUNTS = 5;

/** Sends a new report to the owner through Resend. Without a key, or when it fails, the report is still in the bar. */
export async function mailReport(id: number, site: string): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  const to = (process.env.ADMIN_EMAILS ?? "").split(",")[0].trim();
  if (!key || !to) return;
  try {
    const [r] = await asService((q) => q<Pick<Report, "kind" | "body" | "lesson_id" | "lesson" | "slug" | "title"> & { account: boolean; today: number; accounts: number }>(
      `select r.kind, r.body, l.id lesson_id, l.title lesson, b.slug, b.title, r.user_id is not null account,
         (select count(*)::int from reports where created_at > now() - interval '1 day') today,
         (select count(user_id)::int from reports where created_at > now() - interval '1 day') accounts
       from reports r left join lessons l on l.id = r.lesson_id left join resources b on b.id = coalesce(r.resource_id, l.resource_id)
       where r.id = $1`, [id]));
    if (!r || (r.today > FOR_ALL && !(r.account && r.accounts <= FOR_ACCOUNTS))) return;
    // after this one nothing is left for anybody
    const last = r.today >= FOR_ALL && r.accounts >= FOR_ACCOUNTS;
    const about = r.slug && [r.lesson ? `${r.title}: ${r.lesson}` : r.title, `${site}${r.lesson_id ? `/learn/lesson/${r.lesson_id}` : `/learn/book/${r.slug}`}`].join("\n");
    const text = [m.report[r.kind], about, r.body, last ? m.reports.mailLast : m.reports.mailClose].filter(Boolean).join("\n\n");
    const answer = await fetch("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(10_000),
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      // without a domain of our own, Resend sends from this address, and only to the owner of the Resend account
      body: JSON.stringify({ from: `${m.app.name} <onboarding@resend.dev>`, to: [to], subject: fmt(m.reports.mailSubject, { t: m.report[r.kind] }), text }),
    });
    if (!answer.ok) console.error("report mail refused", answer.status);
  } catch (e) {
    console.error("report mail failed", e instanceof Error ? e.name : "");
  }
}
