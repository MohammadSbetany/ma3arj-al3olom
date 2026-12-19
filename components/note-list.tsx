import Link from "next/link";
import { Bookmark } from "lucide-react";
import { clock, digits, fmt, m } from "@/lib/i18n";
import type { Note } from "@/lib/notes";

const href = (n: Note) => (n.lessonId ? `/learn/lesson/${n.lessonId}?t=${n.at ?? 0}` : `/learn/book/${n.slug}?p=${n.page ?? 1}`);

export function NoteList({ notes }: { notes: Note[] }) {
  return (
    <ul className="mt-2 divide-y divide-line">
      {notes.filter((n) => n.title).map((n) => (
        <li key={n.id} className="py-4">
          <Link href={href(n)} className="inline-flex min-h-8 items-center gap-1.5 text-blue hover:underline">
            {n.bookmark && <Bookmark className="size-4 fill-current" />}<bdi>{n.title}</bdi>، {n.lessonId ? clock(n.at ?? 0) : fmt(m.book.page, { n: digits(String(n.page ?? 1)) })}
          </Link>
          {n.quote && <blockquote className="book-text border-s-2 border-saffron ps-3 text-lg">{n.quote}</blockquote>}
          {n.body && <p className="max-w-[70ch] whitespace-pre-wrap break-words">{n.body}</p>}
        </li>
      ))}
    </ul>
  );
}
