"use client";
import Link from "next/link";
import { Check, Copy, Globe, Send, ThumbsDown, ThumbsUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Block, Nearby } from "@/lib/ai/types";
import { fmt, m } from "@/lib/i18n";
import { Answer } from "./answer";

type Place = { kind: "lesson" | "book" | "science"; id: number; title: string };
type Turn = { q: string; a?: { id: number | null; outcome: string; blocks: Block[]; nearby: Nearby[]; science: { slug: string; title: string } | null; generated: boolean }; error?: string };

const ERRORS: Record<string, string> = { not_ready: m.assistant.notReady, budget: m.assistant.budget, invalid: m.assistant.tooLong };

export function AssistantPanel({ signedIn, ready, mode, topic, place, position }: {
  signedIn: boolean; ready: boolean; mode: "topic" | "explain_only"; topic: string; place: Place; position: () => number;
}) {
  const fiqh = mode === "explain_only";
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [stage, setStage] = useState<"searching" | "checking" | null>(null);
  const conv = useRef<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (turns.length) end.current?.scrollIntoView({ block: "nearest" });
  }, [turns, stage]);

  const title = !fiqh ? m.assistant.name : place.kind === "lesson" ? m.assistant.nameLesson : m.assistant.nameBook;
  const finish = (t: Partial<Turn>) => setTurns((ts) => ts.map((x, i) => (i === ts.length - 1 ? { ...x, ...t } : x)));

  async function ask(question: string, wider = false) {
    if (question.trim().length < 2 || stage) return;
    setTurns((t) => [...t, { q: question.trim() }]);
    setText("");
    setStage("searching");
    try {
      const r = await fetch("/api/ask", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ question, wider, conversationId: conv.current, place: { kind: place.kind, id: place.id, position: position() } }) });
      if (!r.ok || !r.body) {
        const code = (await r.json().catch(() => ({}))).error as string;
        finish({ error: code === "limit" ? fmt(m.assistant.limit, { n: "" }).replace(" ()", "") : (ERRORS[code] ?? m.assistant.error) });
        return;
      }
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        buf += value ?? "";
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const l of lines.filter(Boolean)) {
          const o = JSON.parse(l);
          if (o.stage) setStage(o.stage);
          if (o.done) {
            conv.current = o.conversationId;
            finish(o.outcome === "error" ? { error: m.assistant.error } : { a: { id: o.messageId, outcome: o.outcome, blocks: o.blocks, nearby: o.nearby, science: o.science, generated: o.generated } });
          }
        }
        if (done) break;
      }
    } catch {
      finish({ error: m.assistant.error });
    } finally {
      setStage(null);
    }
  }

  return (
    <section aria-label={title} className="flex h-full min-h-96 flex-col lg:min-h-0">
      <div className="border-b border-line py-3">
        <h2 className="text-base">{title}</h2>
        <p className="text-sm text-soft">{fmt(fiqh ? m.assistant.nowAbout : m.assistant.nowIn, { t: fiqh ? place.title : topic })}</p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-3" aria-live="polite">
        {!ready && <p className="rounded-md bg-sunken p-3 text-[0.95rem]">{m.assistant.notReady}</p>}
        {turns.map((t, i) => (
          <div key={i} className="mb-6">
            <p className="mb-3 w-fit max-w-[90%] rounded-lg bg-blue-wash px-3 py-2"><span className="sr-only">{m.assistant.you}: </span>{t.q}</p>
            {t.error && <p role="alert" className="text-red">{t.error}</p>}
            {t.a && (
              <>
                <Answer {...t.a} />
                {t.a.science && <Link href={`/science/${t.a.science.slug}`} className="btn-line mt-2">{fmt(m.assistant.goScience, { t: t.a.science.title })}</Link>}
                <Tools a={t.a} onWider={!fiqh && i === turns.length - 1 && ["answered", "partial", "no_reliable_source"].includes(t.a.outcome) ? () => ask(t.q, true) : null} />
              </>
            )}
            {!t.a && !t.error && stage && <p className="text-soft">{m.assistant[stage]}</p>}
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="border-t border-line pb-3 pt-3">
        {signedIn ? (
          <form onSubmit={(e) => { e.preventDefault(); void ask(text); }} className="flex items-end gap-2">
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={1000} disabled={!ready} aria-label={m.assistant.placeholder} placeholder={m.assistant.placeholder} className="field resize-none"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(text); } }} />
            <button className="btn-main px-3" disabled={!ready || Boolean(stage) || text.trim().length < 2} aria-label={m.assistant.send}><Send className="size-5 -scale-x-100" /></button>
          </form>
        ) : <p>{m.assistant.login} <Link href="/login" className="text-blue underline underline-offset-4">{m.nav.login}</Link></p>}
        <p className="mt-2 text-sm text-soft">{m.assistant.permanent}</p>
      </div>
    </section>
  );
}

function Tools({ a, onWider }: { a: NonNullable<Turn["a"]>; onWider: (() => void) | null }) {
  const [sent, setSent] = useState(false);
  const [copied, setCopied] = useState(false);
  if (!a.generated && !onWider) return null;
  const rate = async (value: 1 | -1) => {
    const note = value === -1 ? prompt(m.assistant.why) : undefined;
    if (value === -1 && note === null) return;
    await fetch("/api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messageId: a.id, value, note: note || undefined }) }).catch(() => {});
    setSent(true);
  };
  const copy = async () => {
    const src = [...new Map(a.blocks.flatMap((b) => b.citations).map((c) => [c.n, c])).values()];
    await navigator.clipboard.writeText(`${a.blocks.map((b) => b.text + b.citations.map((c) => ` [${c.n}]`).join("")).join("\n\n")}\n\n${src.map((c) => `[${c.n}] ${c.title}${c.place ? `، ${c.place}` : ""}${c.url ? ` ${c.url}` : ""}`).join("\n")}\n\n${m.assistant.generated}`);
    setCopied(true);
  };
  return (
    <div className="mt-1 flex flex-wrap items-center">
      {a.generated && a.id && (sent ? <p className="px-2 text-sm text-soft">{m.assistant.thanks}</p> : (
        <>
          <button type="button" className="icon-btn" title={m.assistant.helpful} aria-label={m.assistant.helpful} onClick={() => rate(1)}><ThumbsUp className="size-4" /></button>
          <button type="button" className="icon-btn" title={m.assistant.wrong} aria-label={m.assistant.wrong} onClick={() => rate(-1)}><ThumbsDown className="size-4" /></button>
        </>
      ))}
      {a.generated && <button type="button" className="icon-btn" title={m.assistant.copy} aria-label={copied ? m.assistant.copied : m.assistant.copy} onClick={copy}>{copied ? <Check className="size-4" /> : <Copy className="size-4" />}</button>}
      {onWider && <button type="button" className="btn-quiet" onClick={onWider}><Globe className="size-4" />{m.assistant.wider}</button>}
    </div>
  );
}
