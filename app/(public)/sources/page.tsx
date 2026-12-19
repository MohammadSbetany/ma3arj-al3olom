import { ProsePage } from "@/components/prose-page";
import { ReportDialog } from "@/components/report-dialog";
import { getUser } from "@/lib/auth";
import { asVisitor } from "@/lib/db";
import { hostName } from "@/lib/hrefs";
import { m, num } from "@/lib/i18n";

const t = m.pages.sources;
export const metadata = { title: t.title };

export default async function Sources() {
  const user = await getUser();
  const { hosts, series } = await asVisitor(user?.id ?? null, async (q) => ({
    hosts: await q<{ host: string; n: number }>("select host, count(*)::int n from resource_links group by host order by n desc"),
    series: await q<{ slug: string; title: string; person: string | null }>(
      `select r.slug, r.title, p.name person from resources r left join people p on p.id = r.speaker_id
       where r.kind in ('video_series','video') order by p.name nulls last, r.title`),
  }));
  return (
    <ProsePage title={t.title} body={t.body}>
      <section className="mt-8 border-t border-line pt-5">
        <h2 className="text-lg">{t.removal}</h2>
        <p className="text-soft">{t.removalNote}</p>
        <ReportDialog target={{}} kinds={["rights"]} className="-ms-2" />
      </section>
      <section className="mt-8">
        <h2 className="text-lg">{t.list}</h2>
        <p className="text-soft">{t.listNote}</p>
        <ul className="mt-3 columns-1 gap-8 sm:columns-2">{hosts.map((h) => (
          <li key={h.host} className="flex justify-between border-b border-line py-2"><a href={`https://${h.host}`} target="_blank" rel="noopener" className="text-blue hover:underline"><bdi dir="ltr">{hostName(h.host)}</bdi></a><span className="text-soft">{num(h.n)}</span></li>
        ))}</ul>
      </section>
      <section className="mt-8">
        <h2 className="text-lg">{t.series}</h2>
        <p className="text-soft">{t.seriesNote}</p>
        <ul className="mt-3 divide-y divide-line">{series.map((s) => <li key={s.slug} className="py-2"><a href={`/learn/series/${s.slug}`} className="hover:text-blue"><bdi>{s.title}</bdi></a> <span className="text-soft">{s.person}</span></li>)}</ul>
      </section>
    </ProsePage>
  );
}
