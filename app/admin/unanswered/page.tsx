import type { Block } from "@/lib/ai/types";
import { asService } from "@/lib/db";
import { m } from "@/lib/i18n";

/** Questions that found no reliable source, or that learners marked as wrong. No names are shown. */
export default async function Unanswered() {
  const rows = await asService((q) => q<{ id: number; question: Block[] | null; topic: string | null; outcome: keyof typeof m.outcome; note: string | null; day: string }>(
    `select a.id, (select u.blocks from messages u where u.conversation_id = a.conversation_id and u.id < a.id and u.role = 'user' order by u.id desc limit 1) question,
       s.title topic, a.outcome, a.feedback_note note, to_char(a.created_at, 'YYYY-MM-DD') as day
     from messages a join conversations c on c.id = a.conversation_id left join sciences s on s.id = c.topic_id
     where a.role = 'assistant' and (a.outcome in ('no_reliable_source','error') or a.feedback = -1) order by a.id desc limit 200`));
  if (!rows.length) return <p>{m.admin.none}</p>;
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => <li key={r.id} className="py-3"><p>{r.question?.[0]?.text}</p><p className="text-sm text-soft">{[r.topic, m.outcome[r.outcome], r.day, r.note].filter(Boolean).join("، ")}</p></li>)}
    </ul>
  );
}
