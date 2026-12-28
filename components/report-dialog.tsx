"use client";
import { Dialog } from "radix-ui";
import { Flag, X } from "lucide-react";
import { useState } from "react";
import { m } from "@/lib/i18n";

type Kind = "broken_video" | "text_error" | "rights" | "other";

/** With one kind only there is nothing to choose, so the learner has to write something. */
export function ReportDialog({ target, kinds, label, className = "" }: { target: { lessonId?: number; resourceId?: number }; kinds: Kind[]; label?: string; className?: string }) {
  const one = kinds.length === 1;
  const [state, setState] = useState<"idle" | "busy" | "sent" | "failed">("idle");
  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setState("busy");
    const r = await fetch("/api/reports", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...target, kind: f.get("kind"), body: f.get("body") }) }).catch(() => null);
    setState(r?.ok ? "sent" : "failed");
  }
  return (
    <Dialog.Root onOpenChange={(o) => o && setState("idle")}>
      <Dialog.Trigger className={`btn-quiet text-soft ${className}`}><Flag className="size-4" />{label ?? m.lesson.report}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content aria-describedby={undefined} className="fixed inset-x-4 top-[12dvh] z-50 mx-auto max-w-md rounded-lg bg-surface p-5 shadow-xl">
          <div className="flex items-center justify-between">
            <Dialog.Title className="text-lg">{label ?? m.report.title}</Dialog.Title>
            <Dialog.Close className="icon-btn -me-2" aria-label={m.common.close}><X className="size-5" /></Dialog.Close>
          </div>
          {state === "sent" ? <p role="status" className="py-4">{m.report.sent}</p> : (
            <form onSubmit={send} className="mt-2 grid gap-3">
              {one ? <input type="hidden" name="kind" value={kinds[0]} /> : (
                <label className="grid gap-1 text-sm">{m.report.kind}
                  <select name="kind" className="field text-base">{kinds.map((k) => <option key={k} value={k}>{m.report[k]}</option>)}</select>
                </label>
              )}
              <label className="grid gap-1 text-sm">{m.report.body}<textarea name="body" rows={4} maxLength={2000} required={one} className="field text-base" /></label>
              {state === "failed" && <p role="alert" className="text-red">{m.report.failed}</p>}
              <button className="btn-main" disabled={state === "busy"}>{m.report.send}</button>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
