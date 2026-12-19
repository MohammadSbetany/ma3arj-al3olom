"use client";
import { ArrowLeft, ArrowRight } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";
import type { useProgress } from "@/lib/client/progress-store";
import { digits, fmt, m } from "@/lib/i18n";
import { union } from "@/lib/progress/ranges";
import { PAGE_READ_MS, type BookState } from "@/lib/progress/rules";

/** A permitted PDF, drawn page by page in the same frame as the text reader. */
export function PdfReader({ slug, id, state, record, openAt }: { slug: string; id: number; state?: BookState; record: ReturnType<typeof useProgress>["record"]; openAt: number | null }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  const [n, setN] = useState(openAt ?? state?.last ?? 1);
  const canvas = useRef<HTMLCanvasElement>(null);
  const read = useRef(state?.read ?? []);
  useEffect(() => {
    let live = true;
    let d: PDFDocumentProxy | undefined;
    (async () => {
      const pdf = await import("pdfjs-dist");
      pdf.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      d = await pdf.getDocument({ url: `/api/books/${encodeURIComponent(slug)}/pdf` }).promise;
      if (live) setDoc(d);
    })().catch(() => live && setFailed(true));
    return () => {
      live = false;
      void d?.loadingTask.destroy();
    };
  }, [slug]);
  useEffect(() => {
    if (!doc || !canvas.current) return;
    const c = canvas.current;
    let task: { cancel(): void; promise: Promise<void> } | undefined;
    let live = true;
    doc.getPage(Math.min(n, doc.numPages)).then((p) => {
      if (!live) return;
      const w = c.parentElement!.clientWidth;
      const vp = p.getViewport({ scale: (w / p.getViewport({ scale: 1 }).width) * Math.min(window.devicePixelRatio, 2) });
      c.width = vp.width;
      c.height = vp.height;
      task = p.render({ canvas: c, viewport: vp });
      task.promise.catch(() => {});
    });
    const t = setTimeout(() => {
      read.current = union(read.current, [[n, n + 1]]);
      record({ type: "book", id, last: n, read: read.current, at: Date.now() });
    }, PAGE_READ_MS);
    return () => {
      live = false;
      clearTimeout(t);
      task?.cancel();
    };
  }, [doc, n, id, record]);
  if (failed) return <p className="py-10 text-soft">{m.book.pdfFail}</p>;
  return (
    <div className="mx-auto mt-5 max-w-3xl">
      {!doc && <p className="text-soft">{m.common.loading}</p>}
      <canvas ref={canvas} className="w-full rounded border border-line bg-surface" role="img" aria-label={fmt(m.book.page, { n: digits(String(n)) })} />
      <nav className="mt-3 flex items-center justify-between">
        <button type="button" className="btn-line" disabled={n <= 1} onClick={() => setN(n - 1)}><ArrowRight className="size-4" />{m.book.prev}</button>
        <span className="text-soft">{fmt(m.book.page, { n: digits(String(n)) })}</span>
        <button type="button" className="btn-line" disabled={!doc || n >= doc.numPages} onClick={() => setN(n + 1)}>{m.book.next}<ArrowLeft className="size-4" /></button>
      </nav>
    </div>
  );
}
