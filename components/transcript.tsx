"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { LocateFixed, Search } from "lucide-react";
import { clock, fmt, m } from "@/lib/i18n";

type Seg = { s: number; e: number; t: string };

export function Transcript({ lessonId, time, onSeek }: { lessonId: number; time: number; onSeek: (s: number) => void }) {
  const [data, setData] = useState<{ source: string; segments: Seg[] } | "error" | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Set<number> | null>(null);
  const [follow, setFollow] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const auto = useRef(0);

  useEffect(() => {
    let live = true;
    fetch(`/api/lessons/${lessonId}/transcript`).then((r) => (r.ok ? r.json() : "error")).catch(() => "error").then((d) => live && setData(d));
    return () => {
      live = false;
    };
  }, [lessonId]);

  // matching runs in the database, where Arabic spelling is normalised once for the whole app
  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => fetch(`/api/lessons/${lessonId}/transcript?q=${encodeURIComponent(q.trim())}`)
      .then((r) => r.json()).then((d) => setHits(new Set(d.hits ?? []))).catch(() => setHits(new Set())), 250);
    return () => clearTimeout(t);
  }, [q, lessonId]);

  const segs = useMemo(() => (data && data !== "error" ? data.segments : []), [data]);
  const now = useMemo(() => {
    let a = 0, b = segs.length - 1, hit = -1;
    while (a <= b) {
      const mid = (a + b) >> 1;
      if (segs[mid].s <= time + 0.3) {
        hit = mid;
        a = mid + 1;
      } else b = mid - 1;
    }
    return hit;
  }, [segs, time]);

  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>(`[data-i="${now}"]`);
    if (!follow || !el || !box.current) return;
    auto.current = performance.now();
    box.current.scrollTo({ top: el.offsetTop - box.current.clientHeight / 3, behavior: "smooth" });
  }, [now, follow]);

  if (!data) return <p className="p-4 text-soft">{m.common.loading}</p>;
  if (data === "error") return <p className="p-4 text-soft">{m.common.error}</p>;
  if (!segs.length) return <p className="p-4 text-soft">{m.lesson.noTranscript}</p>;
  const all = segs.map((s, i) => ({ ...s, i }));
  const shown = q.trim().length > 1 && hits ? all.filter((s) => hits.has(s.i)) : all;
  return (
    <div className="flex h-full max-h-[70dvh] flex-col lg:max-h-none">
      <div className="border-b border-line py-2">
        <label className="relative block">
          <span className="sr-only">{m.lesson.searchIn}</span>
          <Search className="pointer-events-none absolute start-3 top-3.5 size-4 text-soft" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={m.lesson.searchIn} className="field ps-9" />
        </label>
        <p className="mt-2 text-sm text-soft">
          {data.source !== "manual" && m.lesson.auto} {data.source === "faqieh" && <a className="text-blue underline underline-offset-4" href="https://faqieh.com" target="_blank" rel="noopener">{m.lesson.credit}</a>}
        </p>
      </div>
      <div className="relative min-h-0 flex-1">
        <div ref={box} className="relative h-full overflow-y-auto py-2"
          onWheel={() => setFollow(false)} onTouchMove={() => setFollow(false)}
          onKeyDown={(e) => ["ArrowUp", "ArrowDown", "PageUp", "PageDown"].includes(e.key) && setFollow(false)}>
          {shown.length === 0 && <p className="p-3 text-soft">{m.lesson.noMatch}</p>}
          {shown.map((s) => (
            <button key={s.i} type="button" data-i={s.i} onClick={() => onSeek(s.s)} aria-current={s.i === now ? "true" : undefined} aria-label={`${fmt(m.lesson.jump, { t: clock(s.s) })}: ${s.t}`}
              className="flex w-full gap-3 rounded-md px-2 py-1.5 text-start hover:bg-sunken aria-[current]:bg-saffron-wash">
              <span className="w-12 shrink-0 pt-0.5 text-sm text-soft">{clock(s.s)}</span><span>{s.t}</span>
            </button>
          ))}
        </div>
        {!follow && !q && (
          <button type="button" onClick={() => setFollow(true)} className="btn-main absolute bottom-3 start-1/2 translate-x-1/2 shadow-lg"><LocateFixed className="size-4" />{m.lesson.backToNow}</button>
        )}
      </div>
    </div>
  );
}
