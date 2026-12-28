import Link from "@/components/link";
import { allow, clientIp } from "@/lib/http";
import { fmt, m } from "@/lib/i18n";
import { searchAll, type Hit } from "@/lib/search";

export const metadata = { title: m.search.title };

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const raw = (await searchParams).q;
  const q = (Array.isArray(raw) ? raw[0] : raw)?.trim() ?? "";
  // a search costs much more than a page; the limit is high because a whole mosque can share one address
  const busy = q.length > 1 && !allow(`search:${await clientIp()}`, 300);
  const r = q.length > 1 && !busy ? await searchAll(q) : null;
  const groups = r ? ([["sciences", r.sciences], ["books", r.books], ["lessons", r.lessons], ["texts", r.texts]] as const).filter(([, h]) => h.length) : [];
  return (
    <div className="wrap max-w-3xl py-8">
      <h1 className="text-2xl font-bold">{m.search.title}</h1>
      <form role="search" className="mt-4 flex gap-2">
        <input name="q" type="search" defaultValue={q} maxLength={100} aria-label={m.search.placeholder} placeholder={m.search.placeholder} className="field" />
        <button className="btn-main">{m.search.button}</button>
      </form>
      {busy && <p role="alert" className="mt-6">{m.search.busy}</p>}
      {r && !groups.length && <p className="mt-6">{fmt(m.search.none, { q })}</p>}
      {groups.map(([k, hits]) => (
        <section key={k} className="mt-7">
          <h2 className="border-b border-line pb-1 text-lg">{m.search[k]}</h2>
          <ul className="divide-y divide-line">
            {hits.map((h: Hit & { snippet?: string }, i) => (
              <li key={i}><Link href={h.href} className="group block py-3"><bdi className="font-medium group-hover:text-blue group-hover:underline">{h.title}</bdi>{h.sub && <span className="block text-sm text-soft"><bdi>{h.sub}</bdi></span>}{h.snippet && <span className="mt-1 block">{h.snippet}…</span>}</Link></li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
