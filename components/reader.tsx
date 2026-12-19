"use client";
import { Dialog, Tabs } from "radix-ui";
import { AArrowDown, AArrowUp, ArrowLeft, ArrowRight, List, Search, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BookPage } from "@/lib/catalog";
import type { useProgress } from "@/lib/client/progress-store";
import { digits, fmt, latin, m } from "@/lib/i18n";
import { union } from "@/lib/progress/ranges";
import { PAGE_READ_MS, type Progress } from "@/lib/progress/rules";
import { AssistantPanel } from "./assistant-panel";
import { NotesPanel } from "./notes-panel";
import { ReportDialog } from "./report-dialog";

type Page = { seq: number; volume: string | null; label: string | null; body: string; footnotes: string | null; review: boolean };
type Hit = { seq: number; label: string | null; volume: string | null; snippet: string };
const SIZES = [16, 18, 20, 22, 24, 28, 32];

export function Reader({ book, head, signedIn, progress, record, openAt, aiReady }: {
  book: BookPage; head: React.ReactNode; signedIn: boolean; progress: Progress; record: ReturnType<typeof useProgress>["record"]; openAt: number | null; aiReady: boolean;
}) {
  const saved = progress.books[book.id];
  const last = book.pages ?? 1;
  const [seq, setSeq] = useState(openAt ?? saved?.last ?? 1);
  const [pages, setPages] = useState<Record<number, Page>>({});
  const [failed, setFailed] = useState(false);
  const [size, setSize] = useState(20);
  const [msg, setMsg] = useState("");
  const [quote, setQuote] = useState("");
  const text = useRef<HTMLDivElement>(null);
  const page = pages[seq];
  const api = `/api/books/${encodeURIComponent(book.slug)}`;

  // one window of five pages at a time, fetched before the student reaches its edge
  useEffect(() => {
    const want = !pages[seq] ? seq : seq + 2 <= last && !pages[seq + 2] ? seq + 1 : null;
    if (want === null) return;
    let live = true;
    fetch(`${api}/pages?from=${want}`).then((r) => (r.ok ? r.json() : Promise.reject(r))).then((d: { pages: Page[] }) => {
      if (!live) return;
      setFailed(false);
      setPages((p) => ({ ...p, ...Object.fromEntries(d.pages.map((x) => [x.seq, x])) }));
    }).catch(() => live && !pages[seq] && setFailed(true));
    return () => {
      live = false;
    };
  }, [seq, pages, api, last]);

  // a page counts as read after ten seconds in view
  const read = useRef(saved?.read ?? []);
  useEffect(() => {
    if (!page) return;
    record({ type: "book", id: book.id, last: seq, read: read.current, at: Date.now() });
    const t = setTimeout(() => {
      if (document.visibilityState !== "visible") return;
      read.current = union(read.current, [[seq, seq + 1]]);
      record({ type: "book", id: book.id, last: seq, read: read.current, at: Date.now() });
    }, PAGE_READ_MS);
    return () => clearTimeout(t);
  }, [page, seq, book.id, record]);

  const go = useCallback((n: number) => {
    setSeq(Math.min(Math.max(1, n), last));
    setMsg("");
    text.current?.scrollIntoView({ block: "start" });
  }, [last]);

  async function jump(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const n = latin(String(new FormData(e.currentTarget).get("page") ?? "").trim());
    if (!n) return;
    const r = await fetch(`${api}/pages?label=${encodeURIComponent(n)}${page?.volume ? `&volume=${encodeURIComponent(page.volume)}` : ""}`);
    if (r.ok) go((await r.json()).seq);
    else setMsg(m.book.noPages);
  }
  const select = () => setQuote(window.getSelection()?.toString().trim().slice(0, 1000) ?? "");
  const step = (d: number) => setSize((s) => SIZES[Math.min(SIZES.length - 1, Math.max(0, SIZES.indexOf(s) + d))]);
  const place = page && [page.volume && fmt(m.book.volume, { n: digits(page.volume) }), page.label && fmt(m.book.page, { n: digits(page.label) })].filter(Boolean).join("، ");

  return (
    <div className="mx-auto grid w-full max-w-[90rem] gap-8 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_26rem]">
      <div className="min-w-0">
        {head}
        <div ref={text} className="sticky top-16 z-20 mt-4 flex scroll-mt-16 flex-wrap items-center gap-1 border-b border-line bg-bg py-1">
          <Drawer book={book} api={api} go={go} />
          <button type="button" className="icon-btn" aria-label={m.book.fontDown} onClick={() => step(-1)}><AArrowDown className="size-5" /></button>
          <button type="button" className="icon-btn" aria-label={m.book.fontUp} onClick={() => step(1)}><AArrowUp className="size-5" /></button>
          <form onSubmit={jump} className="ms-auto flex items-center gap-1">
            <input name="page" inputMode="numeric" aria-label={m.book.goTo} placeholder={m.book.goTo} className="field w-36" /><button className="btn-quiet">{m.book.go}</button>
          </form>
        </div>
        {msg && <p role="alert" className="mt-2 text-red">{msg}</p>}
        {failed ? <p className="py-10 text-soft">{m.common.error}</p> : !page ? <p className="py-10 text-soft">{m.common.loading}</p> : (
          <article onMouseUp={select} onTouchEnd={select} aria-label={place || undefined} className="mx-auto max-w-[42rem] py-6">
            {page.review && <p className="mb-4 rounded-md bg-saffron-wash px-3 py-2 text-saffron-ink">{m.book.review}</p>}
            <div className="book-text" style={{ fontSize: size }}>{page.body.split("\n").filter(Boolean).map((p, i) => <p key={i} className="mb-3">{p}</p>)}</div>
            {page.footnotes && <section aria-label={m.book.footnotes} className="book-text mt-6 whitespace-pre-wrap border-t border-line pt-3 text-soft" style={{ fontSize: Math.max(16, size - 4) }}>{page.footnotes}</section>}
            <p className="mt-6 text-center text-soft">{place}</p>
          </article>
        )}
        <nav className="flex items-center justify-between border-t border-line pt-3">
          <button type="button" className="btn-line" disabled={seq <= 1} onClick={() => go(seq - 1)}><ArrowRight className="size-4" />{m.book.prev}</button>
          <ReportDialog target={{ resourceId: book.id }} kinds={["text_error", "rights", "other"]} />
          <button type="button" className="btn-line" disabled={seq >= last} onClick={() => go(seq + 1)}>{m.book.next}<ArrowLeft className="size-4" /></button>
        </nav>
      </div>
      <Tabs.Root defaultValue="ask" className="flex min-w-0 flex-col lg:sticky lg:top-20 lg:h-[calc(100dvh-6rem)]">
        <Tabs.List className="flex gap-1 border-b border-line">
          {(["ask", "notes"] as const).map((t) => <Tabs.Trigger key={t} value={t} className="min-h-12 border-b-2 border-transparent px-3 text-soft hover:text-ink data-[state=active]:border-blue data-[state=active]:font-medium data-[state=active]:text-ink">{m.lesson[t]}</Tabs.Trigger>)}
        </Tabs.List>
        <Tabs.Content value="ask" forceMount className="min-h-0 flex-1 data-[state=inactive]:hidden">
          {book.context && <AssistantPanel signedIn={signedIn} ready={aiReady} mode={book.context.mode} topic={book.context.topicTitle} place={{ kind: "book", id: book.id, title: book.title }} position={() => seq} />}
        </Tabs.Content>
        <Tabs.Content value="notes" className="min-h-0 flex-1 overflow-y-auto"><NotesPanel signedIn={signedIn} resourceId={book.id} position={() => seq} now={seq} onSeek={go} quote={quote} onQuoteUsed={() => setQuote("")} /></Tabs.Content>
      </Tabs.Root>
    </div>
  );
}

function Drawer({ book, api, go }: { book: BookPage; api: string; go: (n: number) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => fetch(`${api}/search?q=${encodeURIComponent(q.trim())}`).then((r) => r.json()).then((d) => setHits(d.hits ?? [])).catch(() => setHits([])), 300);
    return () => clearTimeout(t);
  }, [q, api]);
  const depth = useMemo(() => {
    const d = new Map<number, number>();
    for (const s of book.sections) d.set(s.id, s.parentId ? (d.get(s.parentId) ?? 0) + 1 : 0);
    return d;
  }, [book.sections]);
  const pick = (n: number) => {
    setOpen(false);
    go(n);
  };
  const searching = q.trim().length >= 2;
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className="btn-quiet"><List className="size-5" />{m.book.contents}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content aria-describedby={undefined} className="fixed inset-y-0 start-0 z-50 flex w-[min(24rem,92vw)] flex-col bg-surface p-4 shadow-xl">
          <div className="flex items-center justify-between"><Dialog.Title>{m.book.contents}</Dialog.Title><Dialog.Close className="icon-btn" aria-label={m.common.close}><X className="size-5" /></Dialog.Close></div>
          <label className="relative my-2 block"><span className="sr-only">{m.book.searchIn}</span><Search className="pointer-events-none absolute start-3 top-3.5 size-4 text-soft" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={m.book.searchIn} className="field ps-9" /></label>
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {searching ? hits?.map((h) => (
              <li key={h.seq}><button type="button" onClick={() => pick(h.seq)} className="w-full rounded-md p-2 text-start hover:bg-sunken"><span className="text-sm text-soft">{h.volume && `${fmt(m.book.volume, { n: digits(h.volume) })}، `}{fmt(m.book.page, { n: digits(h.label ?? String(h.seq)) })}</span><span className="block">…{h.snippet}…</span></button></li>
            )) : book.sections.map((s) => (
              <li key={s.id}><button type="button" onClick={() => pick(s.seq)} style={{ paddingInlineStart: `${0.5 + (depth.get(s.id) ?? 0)}rem` }} className="min-h-11 w-full rounded-md p-2 text-start hover:bg-sunken">{s.title}</button></li>
            ))}
            {searching && hits?.length === 0 && <li className="p-2 text-soft">{fmt(m.search.none, { q })}</li>}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
