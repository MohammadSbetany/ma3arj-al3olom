"use client";
import Link from "next/link";
import { Circle, CircleCheck, ExternalLink } from "lucide-react";
import { useEffect } from "react";
import type { BookPage } from "@/lib/catalog";
import { setLast, useProgress } from "@/lib/client/progress-store";
import { hostName } from "@/lib/hrefs";
import { fmt, m } from "@/lib/i18n";
import type { Progress } from "@/lib/progress/rules";
import { PdfReader } from "./pdf-reader";
import { Reader } from "./reader";
import { ReportDialog } from "./report-dialog";

export function BookView({ book, signedIn, initial, openAt, aiReady }: { book: BookPage; signedIn: boolean; initial: Progress; openAt: number | null; aiReady: boolean }) {
  const { progress, record } = useProgress(signedIn, initial);
  const { context } = book;
  useEffect(() => {
    setLast({ href: `/learn/book/${book.slug}`, title: book.title, sub: book.person ?? "" });
    if (context) record({ type: "enroll", id: context.scienceId });
  }, [book.slug, book.title, book.person, context, record]);

  const done = book.itemId ? Boolean(progress.items[book.itemId]) : false;
  const head = (
    <header>
      {context && <Link href={`/science/${context.scienceSlug}?stage=${context.stage}`} className="inline-flex min-h-8 items-center text-sm text-soft hover:text-blue">{context.scienceTitle}{context.stageTitle !== context.scienceTitle && `، ${context.stageTitle}`}</Link>}
      <h1 className="text-2xl font-bold"><bdi>{book.title}</bdi></h1>
      {book.person && <p className="text-lg text-soft">{book.person}</p>}
      {(book.edition || book.publisher) && <p className="text-soft">{fmt(m.book.edition, { t: [book.publisher, book.edition].filter(Boolean).join("، ") })}</p>}
      {book.linkNote && <p className="text-soft">{book.linkNote}</p>}
    </header>
  );
  const mark = book.itemId && (
    <button type="button" aria-pressed={done} onClick={() => record({ type: "item", id: book.itemId!, done: !done })} className={`btn-line ${done ? "border-green text-green" : ""}`}>
      {done ? <CircleCheck className="size-5" /> : <Circle className="size-5" />}{done ? m.item.done : m.item.markRead}
    </button>
  );

  if (book.access === "text") return <Reader book={book} head={head} signedIn={signedIn} progress={progress} record={record} openAt={openAt} aiReady={aiReady} />;
  if (book.access === "pdf") return <div className="wrap py-6">{head}<PdfReader slug={book.slug} id={book.id} state={progress.books[book.id]} record={record} openAt={openAt} /></div>;
  if (book.access === "embed" && book.archiveId)
    return (
      <div className="wrap py-6">
        {head}
        <iframe title={book.title} src={`https://archive.org/embed/${encodeURIComponent(book.archiveId)}`} allowFullScreen className="mt-5 h-[80dvh] w-full rounded-lg border border-line bg-surface" />
        <div className="mt-3 flex flex-wrap items-center gap-3">{mark}<p className="text-sm text-soft">{m.book.embedNote}</p><Links book={book} /></div>
      </div>
    );
  return (
    <div className="wrap max-w-3xl py-8">
      {head}
      <div className="mt-6 border-t border-line pt-5">
        {book.kind === "book" && <><p className="font-medium">{m.book.notInApp}</p><p className="text-soft">{m.book.notInAppNote}</p></>}
        <Links book={book} />
        <div className="mt-5 flex flex-wrap items-center gap-2">{mark}<ReportDialog target={{ resourceId: book.id }} kinds={["rights", "text_error", "other"]} /></div>
      </div>
    </div>
  );
}

function Links({ book }: { book: BookPage }) {
  if (!book.links.length) return null;
  return (
    <ul className="mt-4 flex flex-wrap gap-2">
      {book.links.map((l) => (
        <li key={l.url}>
          <a href={l.url} target="_blank" rel="noopener" className="btn-line">
            <ExternalLink className="size-4" />{l.label ?? fmt(book.kind === "article" ? m.item.openSite : m.item.download, { h: hostName(l.host) })}<span className="sr-only">({m.item.external})</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
