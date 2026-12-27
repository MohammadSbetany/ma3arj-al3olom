import { ChevronDown } from "lucide-react";
import { fmt, m } from "@/lib/i18n";

const NOTES = "———";

/** The author's words as printed: one paragraph per line, and the footnotes after a rule. */
export function AuthorText({ text }: { text: string }) {
  const [body, notes] = text.split(`\n${NOTES}\n`);
  const lines = (t: string) => t.split("\n").filter((x) => x.trim());
  return (
    <>
      <div className="grid gap-2.5 leading-8">{lines(body).map((p, n) => <p key={n}>{p}</p>)}</div>
      {notes && <div className="mt-4 grid gap-1 border-t border-line pt-3 text-sm text-soft">{lines(notes).map((p, n) => <p key={n}>{p}</p>)}</div>}
    </>
  );
}

/** An introduction, or the text of the stage when it has no title. Open until it is pressed; the home page starts them closed to keep its list in sight. */
export function AuthorIntro({ title, text, open = true }: { title?: string; text: string; open?: boolean }) {
  return (
    <details open={open} className="group mt-3 max-w-[75ch] rounded-lg border border-line bg-surface">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-4 py-2 font-medium hover:text-blue"><ChevronDown className="size-4 shrink-0 text-soft transition-transform group-open:rotate-180" />{title ? fmt(m.science.introOf, { t: title }) : m.science.authorNote}</summary>
      <div className="px-4 pb-4"><AuthorText text={text} /></div>
    </details>
  );
}
