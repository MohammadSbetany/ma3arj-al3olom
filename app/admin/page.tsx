import { asService } from "@/lib/db";
import { ai } from "@/lib/env";
import { fmt, m, num } from "@/lib/i18n";
import { embedArchive, setSchool } from "./actions";

const t = m.admin;
const usd = (n: number) => <bdi dir="ltr">${n.toFixed(n < 1 ? 3 : 2)}</bdi>;

export default async function Overview() {
  const d = await asService(async (q) => ({
    rows: await q<{ title: string; found: number; published: number; draft: number; hidden: number }>(
      `select s.title, count(distinct r.id)::int found,
         count(distinct r.id) filter (where r.status = 'published' and madhhab_on(r.madhhab) and madhhab_on(s.madhhab))::int published,
         count(distinct r.id) filter (where r.status <> 'published' and madhhab_on(r.madhhab) and madhhab_on(s.madhhab))::int draft,
         count(distinct r.id) filter (where not madhhab_on(r.madhhab) or not madhhab_on(s.madhhab))::int hidden
       from sciences s join stages st on st.science_id = s.id join step_groups g on g.stage_id = st.id join items i on i.group_id = g.id join resources r on r.id = i.resource_id
       group by s.id order by s.sort`),
    schools: await q<{ slug: string; name: string; enabled: boolean; n: number }>("select m.*, (select count(*)::int from resources where madhhab = m.slug) n from madhhabs m order by slug"),
    usage: (await q<{ asked: number; cost: number; users: number; archive: number }>(
      `select (select count(*)::int from messages where role = 'assistant' and created_at >= date_trunc('month', now())) asked,
         (select coalesce(sum(cost_usd), 0)::float8 from messages where role = 'assistant' and created_at >= date_trunc('month', now())) cost,
         (select count(*)::int from profiles) users,
         (select count(*)::int from resources where kind = 'book' and rights = 'unknown' and archive_org_id is not null) archive`))[0],
  }));
  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_20rem]">
      <div className="overflow-x-auto">
        <table className="w-full min-w-lg text-start">
          <thead><tr className="border-b-2 border-ink">{[t.science, t.found, t.published, t.draft, t.hidden].map((h) => <th key={h} className="p-2 text-start font-medium">{h}</th>)}</tr></thead>
          <tbody>{d.rows.map((r) => (
            <tr key={r.title} className="border-b border-line"><th scope="row" className="p-2 text-start font-normal">{r.title}</th>{[r.found, r.published, r.draft, r.hidden].map((n, i) => <td key={i} className={`p-2 ${n ? "" : "text-soft"}`}>{num(n)}</td>)}</tr>
          ))}</tbody>
        </table>
      </div>
      <div className="grid content-start gap-8">
        <section>
          <h2 className="text-lg">{t.usage}</h2>
          <dl className="mt-2 grid grid-cols-2 gap-y-1">
            <dt className="text-soft">{t.users}</dt><dd>{num(d.usage.users)}</dd>
            <dt className="text-soft">{t.asked} ({t.month})</dt><dd>{num(d.usage.asked)}</dd>
            <dt className="text-soft">{t.month}</dt><dd>{usd(d.usage.cost)} / {usd(ai.monthlyBudgetUsd)}</dd>
            <dt className="text-soft">{t.perQuestion}</dt><dd>{usd(d.usage.asked ? d.usage.cost / d.usage.asked : 0)}</dd>
          </dl>
        </section>
        <section>
          <h2 className="text-lg">{t.madhhabs}</h2>
          <p className="text-sm text-soft">{t.schoolNote}</p>
          {d.schools.filter((s) => s.n > 0 || s.enabled).map((s) => (
            <form key={s.slug} action={setSchool} className="mt-2 flex items-center gap-3">
              <input type="hidden" name="slug" value={s.slug} /><input type="hidden" name="enabled" value={s.enabled ? "0" : "1"} />
              <span className="flex-1">{s.name} ({num(s.n)})</span><button className="btn-line">{s.enabled ? t.hideSchool : t.showSchool}</button>
            </form>
          ))}
        </section>
        {d.usage.archive > 0 && (
          <section>
            <h2 className="text-lg">{t.embedAll}</h2>
            <p className="text-sm text-soft">{fmt(t.embedAllNote, { n: d.usage.archive })}</p>
            <form action={embedArchive} className="mt-2"><button className="btn-line">{t.embedDo}</button></form>
          </section>
        )}
      </div>
    </div>
  );
}
