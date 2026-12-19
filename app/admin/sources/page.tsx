import { asService } from "@/lib/db";
import { m } from "@/lib/i18n";
import { addSource, setSource } from "../actions";

const t = m.admin;

export default async function Sources() {
  const { sources, topics } = await asService(async (q) => ({
    sources: await q<{ id: number; name: string; host: string; access: string; approved_by: string | null; enabled: boolean; topics: number[] }>(
      "select t.*, coalesce((select array_agg(science_id) from trusted_source_topics where source_id = t.id), '{}') topics from trusted_sources t order by t.id"),
    topics: await q<{ id: number; title: string }>("select id, title from sciences where is_topic and assistant_mode = 'topic' order by sort"),
  }));
  return (
    <>
      <p className="max-w-[70ch]">{t.sourcesHelp}</p>
      <ul className="mt-4 divide-y divide-line">
        {sources.map((s) => (
          <li key={s.id} className="py-4">
            <form action={setSource} className="grid gap-2">
              <input type="hidden" name="id" value={s.id} />
              <p><strong>{s.name}</strong> <bdi dir="ltr" className="text-soft">{s.host}</bdi> <span className={`tag ${s.enabled ? "bg-green-wash text-green" : "bg-sunken text-soft"}`}>{s.enabled ? t.on : t.off}</span></p>
              <fieldset className="flex flex-wrap gap-x-4"><legend className="text-sm text-soft">{t.topics}</legend>
                {topics.map((x) => <label key={x.id} className="flex min-h-11 items-center gap-2"><input type="checkbox" name="topic" value={x.id} defaultChecked={s.topics.includes(x.id)} className="size-5" />{x.title}</label>)}
              </fieldset>
              <div className="flex flex-wrap gap-2">
                <input name="approved_by" defaultValue={s.approved_by ?? ""} aria-label={t.approvedBy} placeholder={t.approvedBy} className="field w-64" />
                <button name="enabled" value="1" className="btn-line">{s.enabled ? t.save : t.enable}</button>
                {s.enabled && <button name="enabled" value="0" className="btn-line">{t.disable}</button>}
              </div>
            </form>
          </li>
        ))}
      </ul>
      <form action={addSource} className="mt-4 flex flex-wrap gap-2 border-t border-line pt-5">
        <input name="name" required aria-label={t.name} placeholder={t.name} className="field w-56" />
        <input name="host" required dir="ltr" aria-label={t.host} placeholder="www.example.com" className="field w-56" />
        <button className="btn-line">{t.save}</button>
      </form>
    </>
  );
}
