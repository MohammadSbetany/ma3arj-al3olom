"use client";
import Link from "./link";
import { Circle, CircleCheck, ExternalLink } from "lucide-react";
import { useEffect } from "react";
import type { BookPage } from "@/lib/catalog";
import { setLast, useProgress } from "@/lib/client/progress-store";
import { inDrive, isAudio, isFile, mustDownload, openLinks, volume } from "@/lib/hrefs";
import { fmt, m, num } from "@/lib/i18n";
import type { Progress } from "@/lib/progress/rules";
import { FileLink, SaveHint } from "./file-link";
import { PdfReader } from "./pdf-reader";
import { Reader } from "./reader";
import { ReportDialog } from "./report-dialog";

export function BookView({ book, signedIn, initial, openAt }: { book: BookPage; signedIn: boolean; initial: Progress; openAt: number | null }) {
  const { progress, record } = useProgress(signedIn, initial);
  const { context } = book;
  useEffect(() => {
    setLast({ href: `/learn/book/${book.slug}${book.itemId ? `?item=${book.itemId}` : ""}`, title: book.title, sub: book.person ?? "" });
    if (context) record({ type: "enroll", id: context.scienceId });
  }, [book.slug, book.itemId, book.title, book.person, context, record]);

  const done = book.itemId ? Boolean(progress.items[book.itemId]) : false;
  const head = (
    <header>
      {context && <Link data-up href={`/science/${context.scienceSlug}?stage=${context.stage}`} className="-my-1.5 inline-flex min-h-11 items-center text-sm text-soft hover:text-blue">{context.scienceTitle}{context.stageTitle !== context.scienceTitle && `، ${context.stageTitle}`}</Link>}
      <h1 className="text-2xl font-bold"><bdi>{book.title}</bdi></h1>
      {book.person && <p className="text-lg text-soft">{book.person}</p>}
      {(book.edition || book.publisher) && <p className="text-soft">{fmt(m.book.edition, { t: [book.publisher, book.edition].filter(Boolean).join("، ") })}</p>}
      {book.linkNote && <p className="text-soft">{book.linkNote}</p>}
    </header>
  );
  const mark = book.itemId && (
    <button type="button" aria-pressed={done} onClick={() => record({ type: "item", id: book.itemId!, done: !done })} title={done ? m.item.unmark : undefined} className={`btn-line ${done ? "border-green text-green" : ""}`}>
      {done ? <CircleCheck className="size-5" /> : <Circle className="size-5" />}{done ? m.item.done : book.kind === "video" || book.kind === "video_series" ? m.item.markDone : m.item.markRead}
    </button>
  );

  if (book.access === "text") return <Reader book={book} head={<>{head}{mark && <div className="mt-3">{mark}</div>}</>} progress={progress} record={record} openAt={openAt} />;
  if (book.access === "pdf") return <div className="wrap py-6">{head}{mark && <div className="mt-3">{mark}</div>}<PdfReader slug={book.slug} id={book.id} state={progress.books[book.id]} record={record} openAt={openAt} /></div>;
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
        <Links book={book} />
        <div className="mt-5 flex flex-wrap items-center gap-2">{mark}<ReportDialog target={{ resourceId: book.id }} kinds={["rights", "text_error", "other"]} /></div>
      </div>
    </div>
  );
}

function Links({ book }: { book: BookPage }) {
  const links = openLinks(book.links);
  if (!links.length) return <p className="text-soft">{m.item.noLink}</p>;
  const lessons = book.kind === "video" || book.kind === "video_series";
  const open = book.kind === "article" ? m.item.openArticle
    : links.some((l) => isAudio(l.url)) ? m.item.openAudio
    : links.some((l) => isFile(l.url)) ? m.item.openBook
    : lessons ? m.item.lessonsPage : m.item.bookPage;
  const outside = <span className="sr-only">({m.item.external})</span>;
  const hint = links.some((l) => isFile(l.url) && !mustDownload(l.url) && !inDrive(l.url)) && <SaveHint />;
  if (links.length === 1) return <><FileLink url={links[0].url} className="btn-main"><ExternalLink className="size-4" />{open}{outside}</FileLink>{hint}</>;
  const parts = links.map((l, n) => ({ url: l.url, page: book.kind !== "article" && open === m.item.openBook && !isFile(l.url), ...(l.part ? volume(l.part) : { name: num(n + 1), about: null }) }));
  const short = parts.every((p) => !p.about && !p.page && p.name.length < 20);
  return (
    <section aria-labelledby="open">
      <h2 id="open" className="text-lg">{open}</h2>
      <ul className={`mt-2 grid gap-2 ${short ? "grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]" : "sm:grid-cols-2"}`}>
        {parts.map((p) => (
          <li key={p.url}>
            <FileLink url={p.url} className={`btn-line h-full w-full ${short ? "" : "justify-start py-2 text-start"}`}>
              <ExternalLink className="size-4 shrink-0" />
              <span className="min-w-0">
                <bdi className="block">{p.name}</bdi>
                {p.about && <bdi className="block text-sm font-normal text-soft">{p.about}</bdi>}
                {p.page && <span className="block text-sm font-normal text-soft">({m.item.bookPage})</span>}
              </span>
              {outside}
            </FileLink>
          </li>
        ))}
      </ul>
      {hint}
    </section>
  );
}
