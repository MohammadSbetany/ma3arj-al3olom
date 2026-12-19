"use client";
import { Dialog } from "radix-ui";
import { MessageCircleQuestion, X } from "lucide-react";
import { m } from "@/lib/i18n";
import { AssistantPanel } from "./assistant-panel";

/** The assistant on a science page. Not offered in الفقه, where it opens only inside a book or a lesson. */
export function AskSheet({ signedIn, ready, topic, science }: { signedIn: boolean; ready: boolean; topic: string; science: { id: number; title: string } }) {
  return (
    <Dialog.Root>
      <Dialog.Trigger className="btn-line"><MessageCircleQuestion className="size-5" />{m.science.ask}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content aria-describedby={undefined} className="fixed inset-y-0 end-0 z-50 flex w-[min(30rem,100vw)] flex-col bg-surface px-4 shadow-xl">
          <Dialog.Title className="sr-only">{m.assistant.name}</Dialog.Title>
          <Dialog.Close className="icon-btn absolute end-2 top-2" aria-label={m.common.close}><X className="size-5" /></Dialog.Close>
          <AssistantPanel signedIn={signedIn} ready={ready} mode="topic" topic={topic} place={{ kind: "science", id: science.id, title: science.title }} position={() => 0} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
