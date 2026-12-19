"use client";
import Link from "next/link";
import { Bookmark, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { Note } from "@/lib/notes";
import { clock, digits, fmt, m } from "@/lib/i18n";

/** Notes pinned to a second of a lesson, or to a page of a book. */
export function NotesPanel({ signedIn, lessonId, resourceId, position, onSeek, now, quote, onQuoteUsed }: {
  signedIn: boolean; lessonId?: number; resourceId?: number; position: () => number; onSeek: (p: number) => void; now: number; quote?: string; onQuoteUsed?: () => void;
}) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [text, setText] = useState("");
  const [failed, setFailed] = useState(false);
  const query = lessonId ? `lesson=${lessonId}` : `resource=${resourceId}`;
  const load = useCallback(() => fetch(`/api/notes?${query}`).then((r) => r.json()).then((d) => setNotes(d.notes ?? [])).catch(() => setFailed(true)), [query]);
  useEffect(() => {
    if (signedIn) void load();
  }, [signedIn, load]);

  if (!signedIn) return <p className="p-4">{m.notes.login} <Link href="/login" className="text-blue underline underline-offset-4">{m.nav.login}</Link></p>;

  const call = async (method: string, body: object) => {
    const r = await fetch("/api/notes", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setFailed(!r?.ok);
    if (r?.ok) await load();
    return Boolean(r?.ok);
  };
  const add = async (bookmark: boolean) => {
    const p = position();
    const where = lessonId ? { lessonId, at: p } : { resourceId, page: p };
    if (await call("POST", { ...where, body: bookmark ? "" : text, bookmark, quote: quote || undefined })) {
      if (!bookmark) setText("");
      onQuoteUsed?.();
    }
  };
  const label = (p: number) => (lessonId ? clock(p) : fmt(m.book.page, { n: digits(String(p)) }));
  return (
    <div className="py-3">
      {quote && <blockquote className="book-text mb-2 border-s-2 border-saffron ps-3 text-lg">{quote}</blockquote>}
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={10000} aria-label={m.notes.placeholder} placeholder={m.notes.placeholder} className="field" />
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" disabled={!text.trim() && !quote} onClick={() => add(false)} className="btn-main"><Plus className="size-4" />{fmt(m.notes.addAt, { t: label(now) })}</button>
        <button type="button" onClick={() => add(true)} className="btn-line"><Bookmark className="size-4" />{m.notes.bookmark}</button>
      </div>
      {failed && <p role="alert" className="mt-2 text-red">{m.notes.failed}</p>}
      <ul className="mt-3 divide-y divide-line">
        {notes?.map((n) => (
          <li key={n.id} className="flex items-start gap-2 py-2">
            <button type="button" className="btn-quiet shrink-0" onClick={() => onSeek((lessonId ? n.at : n.page) ?? 0)}>{n.bookmark && <Bookmark className="size-4 fill-current" />}{label((lessonId ? n.at : n.page) ?? 0)}</button>
            <div className="min-w-0 flex-1 pt-2">
              {n.quote && <blockquote className="book-text border-s-2 border-saffron ps-2">{n.quote}</blockquote>}
              <p className="whitespace-pre-wrap break-words">{n.body}</p>
            </div>
            <button type="button" className="icon-btn" aria-label={m.notes.delete} onClick={() => confirm(m.notes.confirmDelete) && call("DELETE", { id: n.id })}><Trash2 className="size-4" /></button>
          </li>
        ))}
      </ul>
    </div>
  );
}
