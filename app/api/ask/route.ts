import { z } from "zod";
import { ClaudeBrain } from "@/lib/ai/claude";
import { costUsd } from "@/lib/ai/cost";
import { runFlow } from "@/lib/ai/flow";
import { makeStore, resolvePlace } from "@/lib/ai/store";
import type { Block, Result, Usage } from "@/lib/ai/types";
import { getUser } from "@/lib/auth";
import { asService, asVisitor } from "@/lib/db";
import { ai } from "@/lib/env";
import { allow, bad, readJson, sameOrigin } from "@/lib/http";
import { m } from "@/lib/i18n";

export const maxDuration = 120;
const Body = z.object({
  question: z.string().trim().min(2).max(1000),
  conversationId: z.uuid().nullable().default(null),
  place: z.object({ kind: z.enum(["lesson", "book", "science"]), id: z.number().int().positive(), position: z.number().min(0).max(1e6).default(0) }),
  wider: z.boolean().default(false),
});

/** Sends one JSON object per line: stages first, then the checked answer. Unchecked text is never sent. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return bad(403, "origin");
  const user = await getUser();
  if (!user) return bad(401, "login");
  if (!ai.anthropic) return bad(503, "not_ready");
  if (!allow(`ask:${user.id}`, 6)) return bad(429, "slow_down");
  const body = await readJson(req, Body);
  if (!body) return bad(400, "invalid");

  const r = await resolvePlace(user.id, body.place);
  if (!r) return bad(404, "not_found");
  const [{ spent }] = await asService((q) => q<{ spent: number }>(
    "select coalesce(sum(cost_usd), 0)::float8 spent from messages where role = 'assistant' and created_at >= date_trunc('month', now())"));
  if (spent >= ai.monthlyBudgetUsd) return bad(503, "budget");

  // the topic of a conversation never changes; a question from another topic starts a new one
  const conv = await asVisitor(user.id, async (q) => {
    if (body.conversationId) {
      const [c] = await q<{ id: string }>(
        "select id from conversations where id = $1 and topic_id = $2 and lesson_id is not distinct from $3 and resource_id is not distinct from $4",
        [body.conversationId, r.context.topicId, r.place.lessonId, r.place.resourceId]);
      if (c) return c.id;
    }
    const [c] = await q<{ id: string }>("insert into conversations (user_id, title, topic_id, lesson_id, resource_id) values ($1,$2,$3,$4,$5) returning id",
      [user.id, body.question.slice(0, 80), r.context.topicId, r.place.lessonId, r.place.resourceId]);
    return c.id;
  });
  const history = (await asVisitor(user.id, (q) => q<{ role: "user" | "assistant"; blocks: Block[] }>(
    "select role, blocks from messages where conversation_id = $1 order by id desc limit 6", [conv]))).reverse()
    .map((h) => ({ role: h.role, text: h.blocks.map((b) => b.text).join("\n\n") }));

  const [{ ok }] = await asService((q) => q<{ ok: boolean }>("select take_question($1, $2) ok", [user.id, ai.dailyLimit]));
  if (!ok) return bad(429, "limit");

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctl) {
      const send = (o: object) => {
        try {
          ctl.enqueue(enc.encode(`${JSON.stringify(o)}\n`));
        } catch {
          // the student closed the page; the answer is still saved
        }
      };
      const brain = new ClaudeBrain();
      const began = Date.now();
      let result: Result;
      try {
        result = await runFlow({
          question: body.question, mode: r.context.mode, context: r.student, history, webHosts: r.hosts, wider: body.wider,
          alreadyClarified: history.at(-1)?.text === m.replies.clarify,
        }, brain, makeStore(user.id, r), (stage) => send({ stage }));
      } catch (e) {
        // the question itself never goes to the logs
        console.error("ask failed:", e instanceof Error ? e.name : "unknown", e instanceof Error ? e.message.slice(0, 200) : "");
        result = { outcome: "error", blocks: [], nearby: [], generated: false, chunkIds: [] };
      }
      const id = await save(user.id, conv, body.question, result, brain.usage(), Date.now() - began).catch(() => null);
      if (result.outcome === "error") await asService((q) => q("select return_question($1)", [user.id])).catch(() => {});
      send({ done: true, conversationId: conv, messageId: id, outcome: result.outcome, blocks: result.blocks, nearby: result.nearby, science: result.science ?? null, generated: result.generated });
      try {
        ctl.close();
      } catch {
        // already closed by the browser
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
}

function save(user: string, conv: string, question: string, r: Result, us: Usage[], ms: number): Promise<number> {
  const sum = (k: "input" | "output") => us.reduce((s, u) => s + u[k], 0);
  return asService(async (q) => {
    await q("insert into messages (conversation_id, user_id, role, blocks) values ($1,$2,'user',$3::jsonb)", [conv, user, JSON.stringify([{ text: question, citations: [] }])]);
    const [row] = await q<{ id: number }>(
      `insert into messages (conversation_id, user_id, role, blocks, outcome, model, input_tokens, output_tokens, latency_ms, retrieved_chunk_ids, cost_usd)
       values ($1,$2,'assistant',$3::jsonb,$4,$5,$6,$7,$8,$9::bigint[],$10) returning id`,
      [conv, user, JSON.stringify(r.blocks), r.outcome, r.generated ? ai.answerModel : ai.smallModel, sum("input"), sum("output"), ms, r.chunkIds, costUsd(us).toFixed(6)]);
    return row.id;
  });
}
