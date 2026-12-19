import { asService } from "@/lib/db";
import { m } from "@/lib/i18n";
import { saveResource } from "../actions";

const t = m.admin;
const STATUS = ["draft", "published", "reviewed"] as const;
const LABEL = { draft: t.draft, published: t.published, reviewed: t.hidden };
const RIGHTS = Object.keys(m.rights) as (keyof typeof m.rights)[];

export default async function Content({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const s = await searchParams;
  const status = STATUS.find((x) => x === s.status) ?? "draft";
  const rows = await asService((q) => q<{ id: number; title: string; person: string | null; kind: keyof typeof m.kind; rights: keyof typeof m.rights; rights_note: string | null; url: string | null; where: string | null }>(
    `select r.id, r.title, coalesce(a.name, p.name) person, r.kind, r.rights, r.rights_note, r.external_url url,
       (select s.title || '، ص ' || coalesce(st.source_page::text, '') from items i join step_groups g on g.id = i.group_id join stages st on st.id = g.stage_id join sciences s on s.id = st.science_id where i.resource_id = r.id limit 1) "where"
     from resources r left join people a on a.id = r.author_id left join people p on p.id = r.speaker_id
     where r.status = $1::publish_status and ($2 = '' or strpos(ar_norm(r.title), ar_norm($2)) > 0) order by r.id limit 100`, [status, (s.q ?? "").slice(0, 80)]));
  return (
    <>
      <form className="flex flex-wrap gap-2">
        <input name="q" defaultValue={s.q} aria-label={t.filter} placeholder={t.filter} className="field max-w-xs" />
        <select name="status" defaultValue={status} aria-label={t.status} className="field w-auto">{STATUS.map((x) => <option key={x} value={x}>{LABEL[x]}</option>)}</select>
        <button className="btn-main">{m.search.button}</button>
      </form>
      <p className="mt-3 text-sm text-soft">{t.rightsHelp}</p>
      {!rows.length && <p className="mt-6">{t.none}</p>}
      <ul className="mt-2 divide-y divide-line">
        {rows.map((r) => (
          <li key={r.id} className="py-4">
            <p className="font-medium">{r.title} <span className="font-normal text-soft">{[r.person, m.kind[r.kind], r.where].filter(Boolean).join("، ")}</span></p>
            {r.url && <a href={r.url} target="_blank" rel="noopener" dir="ltr" className="block truncate text-sm text-blue">{decodeURI(r.url)}</a>}
            <form action={saveResource} className="mt-2 flex flex-wrap items-center gap-2">
              <input type="hidden" name="id" value={r.id} />
              <input name="url" type="url" dir="ltr" aria-label={t.addLink} placeholder={t.addLink} className="field w-56" />
              <select name="rights" defaultValue={r.rights} aria-label={t.rights} className="field w-auto">{RIGHTS.map((x) => <option key={x} value={x}>{m.rights[x]}</option>)}</select>
              <input name="note" defaultValue={r.rights_note ?? ""} aria-label={t.rightsNote} placeholder={t.rightsNote} className="field w-56" />
              <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="publish" defaultChecked={status === "published"} className="size-5" />{t.publish}</label>
              <button className="btn-line">{t.save}</button>
            </form>
          </li>
        ))}
      </ul>
    </>
  );
}
