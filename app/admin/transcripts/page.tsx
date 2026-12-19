import { asService } from "@/lib/db";
import { clock, m } from "@/lib/i18n";
import { correctLine } from "../actions";

export default async function Transcripts({ searchParams }: { searchParams: Promise<{ lesson?: string; q?: string }> }) {
  const s = await searchParams;
  const id = Number(s.lesson) || null;
  const rows = id ? await asService((q) => q<{ idx: number; start_s: number; content: string; corrected: boolean }>(
    "select idx, start_s, content, corrected from transcript_segments where lesson_id = $1 and ($2 = '' or strpos(ar_norm(content), ar_norm($2)) > 0) order by idx limit 300", [id, s.q ?? ""])) : [];
  return (
    <>
      <form className="flex flex-wrap gap-2">
        <input name="lesson" inputMode="numeric" defaultValue={s.lesson} aria-label={m.admin.lesson} placeholder={m.admin.lesson} className="field w-40" />
        <input name="q" defaultValue={s.q} aria-label={m.lesson.searchIn} placeholder={m.lesson.searchIn} className="field w-64" />
        <button className="btn-main">{m.admin.load}</button>
      </form>
      {id && !rows.length && <p className="mt-4">{m.lesson.noTranscript}</p>}
      <ul className="mt-4 grid gap-2">
        {rows.map((r) => (
          <li key={r.idx}>
            <form action={correctLine} className="flex items-center gap-2">
              <input type="hidden" name="lesson" value={id!} /><input type="hidden" name="idx" value={r.idx} />
              <span className="w-14 shrink-0 text-sm text-soft">{clock(r.start_s)}</span>
              <input name="text" defaultValue={r.content} aria-label={m.admin.text} className={`field ${r.corrected ? "border-green" : ""}`} />
              <button className="btn-quiet">{m.admin.save}</button>
            </form>
          </li>
        ))}
      </ul>
    </>
  );
}
