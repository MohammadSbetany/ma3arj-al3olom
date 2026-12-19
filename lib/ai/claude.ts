import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { ai } from "../env";
import { CLASSIFY, EXACT, REVIEW, SCORE, contextBlock, systemFor } from "./prompts";
import type { Answer, AnswerInput, Block, Brain, Citation, Passage, Usage } from "./types";
import { placeOf } from "./places";

const Classification = z.object({
  question: z.string(), phrasings: z.array(z.string()), fatwa: z.boolean(), unclear: z.boolean(), asksRuling: z.boolean(), distress: z.boolean(),
  needsEvidence: z.boolean(), scope: z.enum(["on_topic", "supporting", "other_science", "not_islamic", "roadmap", "greeting"]), otherScience: z.string().nullable(),
});
const Scores = z.object({ scores: z.array(z.number().int()) });
const Exact = z.object({
  questionParts: z.array(z.string()), passageParts: z.array(z.string()), differences: z.array(z.string()), match: z.enum(["exact", "none"]), chunkId: z.number().int().nullable(),
});
const ReviewShape = z.object({
  claims: z.array(z.object({ index: z.number().int(), verdict: z.enum(["supported", "partial", "unsupported"]), statesRuling: z.boolean(), keepsConditions: z.boolean() })),
  names: z.array(z.string()), hadith: z.array(z.string()), fatwa: z.boolean(),
});

const passageText = (ps: Passage[]) => ps.map((p, i) => `<passage n="${i + 1}" id="${p.id}" title="${p.resourceTitle} — ${placeOf(p)}">\n${p.content}\n</passage>`).join("\n");

export class ClaudeBrain implements Brain {
  private client = new Anthropic({ timeout: 60_000, maxRetries: 2 });
  private log: Usage[] = [];

  usage = () => this.log;

  private note(model: string, u: Anthropic.Usage) {
    this.log.push({
      model, input: u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0), output: u.output_tokens,
      searches: u.server_tool_use?.web_search_requests ?? 0,
    });
  }

  private async json<T extends z.ZodType>(model: string, system: string, user: string, shape: T, effort: "low" | "medium" = "low"): Promise<z.infer<T>> {
    const r = await this.client.messages.parse({
      model, max_tokens: 6000, system, messages: [{ role: "user", content: user }], output_config: { effort, format: zodOutputFormat(shape) },
    });
    this.note(model, r.usage);
    if (!r.parsed_output) throw new Error(`no structured output (${r.stop_reason})`);
    return r.parsed_output as z.infer<T>;
  }

  async classify(i: Parameters<Brain["classify"]>[0]) {
    const user = [
      `mode: ${i.mode}`, contextBlock(i.context), `<sciences>\n${i.sciences.map((s) => `${s.slug}: ${s.title}`).join("\n")}\n</sciences>`,
      `<history>\n${i.history.map((h) => `${h.role}: ${h.text.slice(0, 800)}`).join("\n")}\n</history>`,
      `<open_text>\n${i.context.nearby.slice(0, 3000)}\n</open_text>`, `<question>\n${i.question}\n</question>`,
    ].join("\n\n");
    const r = await this.json(ai.smallModel, CLASSIFY, user, Classification);
    return { ...r, phrasings: r.phrasings.slice(0, 3) };
  }

  async score(question: string, passages: Passage[]) {
    const r = await this.json(ai.smallModel, SCORE, `<question>\n${question}\n</question>\n${passageText(passages)}`, Scores);
    return passages.map((_, n) => r.scores[n] ?? 0);
  }

  // Sonnet, not the small model: a wrong "exact" here would show a ruling that does not fit
  exactMatch(question: string, passages: Passage[]) {
    return this.json(ai.answerModel, EXACT, `<question>\n${question}\n</question>\n${passageText(passages)}`, Exact, "medium");
  }

  review(i: Parameters<Brain["review"]>[0]) {
    const claims = i.claims.map((c) => `<claim index="${c.index}">\n${c.text}\n${c.sources.map((s) => `<source>\n${s.slice(0, 12_000)}\n</source>`).join("\n")}\n</claim>`);
    return this.json(ai.smallModel, REVIEW, `mode: ${i.mode}\n<question>\n${i.question}\n</question>\n${claims.join("\n")}`, ReviewShape, "medium");
  }

  async answer(i: AnswerInput): Promise<Answer> {
    const content: Anthropic.ContentBlockParam[] = i.passages.map((p) => ({
      type: "search_result", source: `chunk:${p.id}`, title: `${p.resourceTitle} — ${placeOf(p)}`,
      content: [{ type: "text", text: p.content }], citations: { enabled: true },
    }));
    content.push({ type: "text", text: `${contextBlock(i.context)}\n\nالسؤال: ${i.question}` });
    if (i.fixes.length) content.push({ type: "text", text: `مراجعة الجواب السابق وجدت ما يلي. اكتب الجواب من جديد بلا هذه الأخطاء:\n- ${i.fixes.join("\n- ")}` });

    // fetched pages live on the same list of hosts; with no approved host the tools are left out altogether
    const tools: Anthropic.ToolUnion[] = i.webHosts.length ? [
      { type: "web_search_20250305", name: "web_search", max_uses: 3, allowed_domains: i.webHosts },
      { type: "web_fetch_20250910", name: "web_fetch", max_uses: 3, allowed_domains: i.webHosts, citations: { enabled: true }, max_content_tokens: 6000 },
    ] : [];
    const messages: Anthropic.MessageParam[] = [
      ...i.history.slice(-6).map((h) => ({ role: h.role, content: h.text.slice(0, 2000) })), { role: "user", content },
    ];
    const all: Anthropic.ContentBlock[] = [];
    for (let turn = 0; turn < 4; turn++) {
      const r = await this.client.messages.create({
        model: ai.answerModel, max_tokens: 8000, system: systemFor(i.mode), messages, output_config: { effort: "low" }, ...(tools.length ? { tools } : {}),
      });
      this.note(ai.answerModel, r.usage);
      all.push(...r.content);
      if (r.stop_reason !== "pause_turn") {
        if (r.stop_reason !== "end_turn") throw new Error(`answer stopped: ${r.stop_reason}`);
        break;
      }
      messages.push({ role: "assistant", content: r.content });
    }
    return mapAnswer(all, i.passages);
  }
}

/** Three citation types become one. Anything that points at something we did not send or fetch is kept and fails the checks later. */
export function mapAnswer(content: Anthropic.ContentBlock[], passages: Passage[]): Answer {
  const fetched: { url: string; title: string; text: string }[] = [];
  const found: Record<string, string> = {};
  for (const b of content) {
    if (b.type === "web_fetch_tool_result" && b.content.type === "web_fetch_result") {
      const doc = b.content.content;
      fetched.push({ url: b.content.url, title: doc.title ?? b.content.url, text: doc.source.type === "text" ? doc.source.data : "" });
    }
    if (b.type === "web_search_tool_result" && Array.isArray(b.content)) for (const r of b.content) found[r.url] = r.title;
  }
  const webPages: Record<string, string> = Object.fromEntries(Object.keys(found).map((u) => [u, ""]));
  for (const f of fetched) webPages[f.url] = f.text;

  const texts = content.filter((b): b is Anthropic.TextBlock => b.type === "text");
  // text written between searches ("سأبحث…") is not part of the answer
  const lastTool = content.findLastIndex((b) => b.type !== "text" && b.type !== "thinking" && b.type !== "redacted_thinking");
  const answer = lastTool < 0 ? texts : content.slice(lastTool + 1).filter((b): b is Anthropic.TextBlock => b.type === "text");

  const blocks: Block[] = answer.map((b) => ({
    text: b.text,
    citations: (b.citations ?? []).map((c): Citation => {
      if (c.type === "search_result_location") {
        const id = Number(c.source.replace("chunk:", ""));
        const p = passages.find((x) => x.id === id);
        return { n: 0, kind: "app", chunkId: p ? id : -1, title: p?.resourceTitle ?? c.title ?? "", quote: c.cited_text };
      }
      if (c.type === "web_search_result_location") return { n: 0, kind: "web", url: c.url, title: c.title ?? c.url, quote: c.cited_text };
      if (c.type === "char_location") {
        const f = fetched[c.document_index] ?? fetched.find((x) => x.title === c.document_title);
        return { n: 0, kind: "web", url: f?.url ?? "", title: f?.title ?? c.document_title ?? "", quote: c.cited_text };
      }
      return { n: 0, kind: "web", url: "", title: "", quote: "cited_text" in c ? c.cited_text : "" };
    }),
  }));
  return { blocks, webPages };
}
