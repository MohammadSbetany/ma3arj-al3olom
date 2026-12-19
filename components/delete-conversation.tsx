"use client";
import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { m } from "@/lib/i18n";

export function DeleteConversation({ id }: { id: string }) {
  const router = useRouter();
  const go = async () => {
    if (!confirm(m.assistant.confirmDelete)) return;
    const r = await fetch("/api/conversations", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
    if (r.ok) router.refresh();
  };
  return <button type="button" onClick={go} className="btn-quiet mt-2 -ms-2 text-red"><Trash2 className="size-4" />{m.assistant.deleteConv}</button>;
}
