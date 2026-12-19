import { redirect } from "next/navigation";
import { Answer } from "@/components/answer";
import { DeleteConversation } from "@/components/delete-conversation";
import type { Block } from "@/lib/ai/types";
import { getUser } from "@/lib/auth";
import { groupBy } from "@/lib/catalog";
import { asVisitor } from "@/lib/db";
import { m } from "@/lib/i18n";

export const metadata = { title: m.assistant.history };

export default async function History() {
  const user = await getUser();
  if (!user) redirect("/login?next=/assistant");
  const rows = await asVisitor(user.id, (q) => q<{ id: string; title: string; topic: string; msgs: { id: number; role: string; blocks: Block[]; model: string | null; outcome: string | null }[] }>(
    `select c.id, c.title, coalesce(s.title, '') topic,
       (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'role', x.role, 'blocks', x.blocks, 'outcome', x.outcome) order by x.id), '[]') from messages x where x.conversation_id = c.id) msgs
     from conversations c left join sciences s on s.id = c.topic_id order by c.created_at desc limit 100`));
  return (
    <div className="wrap max-w-3xl py-8">
      <h1 className="text-2xl font-bold">{m.assistant.history}</h1>
      {!rows.length && <p className="mt-3 text-soft">{m.assistant.historyEmpty}</p>}
      {[...groupBy(rows, (r) => r.topic)].map(([topic, list]) => (
        <section key={topic} className="mt-6">
          <h2 className="border-b border-line pb-1 text-lg">{topic}</h2>
          {list.map((c) => (
            <details key={c.id} className="border-b border-line">
              <summary className="flex min-h-12 items-center py-2 hover:text-blue">{c.title}</summary>
              <div className="pb-4">
                {c.msgs.map((x) => x.role === "user"
                  ? <p key={x.id} className="my-3 w-fit rounded-lg bg-blue-wash px-3 py-2">{x.blocks[0]?.text}</p>
                  : <Answer key={x.id} blocks={x.blocks} generated={x.blocks.some((b) => b.citations.length > 0)} />)}
                <DeleteConversation id={c.id} />
              </div>
            </details>
          ))}
        </section>
      ))}
    </div>
  );
}
