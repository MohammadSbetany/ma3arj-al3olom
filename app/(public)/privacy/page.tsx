import { ReportDialog } from "@/components/report-dialog";
import { m } from "@/lib/i18n";

const t = m.pages.privacy;
export const metadata = { title: t.title };

/** What the site keeps about a learner. Keep it true: change it together with what is stored. */
export default function Page() {
  return (
    <div className="wrap max-w-3xl py-8">
      <h1 className="text-2xl font-bold">{t.title}</h1>
      <p className="mt-1 text-sm text-soft">{t.updated}</p>
      {t.sections.map((s) => (
        <section key={s.title} className="mt-7">
          <h2 className="text-lg font-bold">{s.title}</h2>
          <div className="mt-2 grid gap-3 text-[1.05rem]">{s.body.map((p) => <p key={p}>{p}</p>)}</div>
        </section>
      ))}
      <section className="mt-7">
        <h2 className="text-lg font-bold">{t.contact}</h2>
        <p className="mt-2 text-[1.05rem]">{t.contactNote}</p>
        <ReportDialog target={{}} kinds={["other"]} label={t.report} className="-ms-3 mt-2" />
      </section>
    </div>
  );
}
