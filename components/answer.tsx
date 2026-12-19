"use client";
import { Popover } from "radix-ui";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import type { Block, Citation, Nearby } from "@/lib/ai/types";
import { m, num } from "@/lib/i18n";

/** Plain text only: model output is never treated as HTML. **bold** is the one mark we honour. */
function Rich({ text }: { text: string }) {
  return text.split(/(\*\*[^*]+\*\*|﴿[^﴾]+﴾)/g).map((p, i) =>
    p.startsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong>
      : p.startsWith("﴿") ? <span key={i} className="font-book text-[1.15em]">{p}</span> : p.replace(/^#+\s*/gm, ""));
}

function Chip({ c }: { c: Citation }) {
  const app = c.kind === "app";
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={`${app ? m.assistant.fromApp : m.assistant.fromWeb} ${num(c.n)}: ${c.title}`}
        className={`mx-0.5 inline-flex size-6 items-center justify-center rounded text-[0.8rem] font-medium ${app ? "bg-blue-wash text-blue" : "border border-saffron text-saffron-ink"}`}>{num(c.n)}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content sideOffset={6} collisionPadding={12} className="z-50 w-[min(22rem,90vw)] rounded-lg border border-line bg-surface p-4 shadow-xl">
          <p className="text-sm text-soft">{app ? m.assistant.fromApp : m.assistant.fromWeb}</p>
          <p className="font-medium">{c.title}</p>
          {c.place && <p className="text-sm text-soft">{c.place}</p>}
          {!app && c.url && <p className="text-sm text-soft"><bdi dir="ltr">{new URL(c.url).hostname}</bdi></p>}
          <blockquote className="mt-2 max-h-56 overflow-y-auto border-s-2 border-line ps-3 text-[0.95rem]">{c.quote}</blockquote>
          {c.href && (app ? <Link href={c.href} className="btn-quiet mt-1 -ms-2">{m.assistant.openPlace}</Link>
            : <a href={c.href} target="_blank" rel="noopener nofollow" className="btn-quiet mt-1 -ms-2"><ExternalLink className="size-4" />{m.assistant.openPlace}</a>)}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function Answer({ blocks, nearby = [], generated }: { blocks: Block[]; nearby?: Nearby[]; generated: boolean }) {
  const sources = [...new Map(blocks.flatMap((b) => b.citations).map((c) => [c.n, c])).values()].sort((a, b) => a.n - b.n);
  return (
    <div>
      {blocks.map((b, i) => (
        <p key={i} className="mb-3 whitespace-pre-wrap break-words last:mb-0"><Rich text={b.text} />{b.citations.map((c) => <Chip key={c.n} c={c} />)}</p>
      ))}
      {nearby.length > 0 && (
        <ul className="mt-2">{nearby.map((n, i) => <li key={i}><Link href={n.href} className="btn-quiet -ms-2 h-auto text-start">{n.title}{n.place && `، ${n.place}`}</Link></li>)}</ul>
      )}
      {sources.length > 0 && (
        <ol className="mt-3 border-t border-line pt-2 text-sm text-soft">
          {sources.map((c) => <li key={c.n}>{num(c.n)}. {c.title}{c.place && `، ${c.place}`}{c.kind === "web" && ` (${m.assistant.fromWeb})`}</li>)}
        </ol>
      )}
      {generated && <p className="mt-2 text-sm text-soft">{m.assistant.generated}</p>}
    </div>
  );
}
