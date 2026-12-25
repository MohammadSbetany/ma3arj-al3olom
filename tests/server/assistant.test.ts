import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asService } from "@/lib/db";
import { m } from "@/lib/i18n";
import { BOOK, FIQH, hostBook, one, post, signIn, transcribedLesson, withDatabase } from "./helpers";

withDatabase();
type Msg = { system: string; messages: { content: string | { type: string; source?: string; title?: string; text?: string; content?: { text: string }[] }[] }[]; tools?: { allowed_domains: string[] }[] };
const LONG = "هذا جواب تجريبي طويل بما يكفي ليحتاج إلى استشهاد، وهو منقول من النص التجريبي.";
const sent: Msg[] = [];
let sort: object = {};
let exact: object = {};
let answer: ((b: Msg) => unknown[]) | null = null;
let stop = "end_turn";
let down = false;

/** Stands in for the model: reads our real requests and answers with fixed, fake content. */
const claude = async (_: unknown, init?: RequestInit) => {
  if (down) return new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "x" } }), { status: 400 });
  const b = JSON.parse(String(init!.body)) as Msg;
  sent.push(b);
  const last = b.messages.at(-1)!.content;
  const user = typeof last === "string" ? last : last.map((x) => x.text ?? "").join("\n");
  const json = (o: object) => [{ type: "text", text: JSON.stringify(o), citations: null }];
  const first = typeof last === "string" ? undefined : last.find((x) => x.type === "search_result");
  const content = b.system.startsWith("You sort questions")
    ? json({ question: user.match(/<question>\n([\s\S]*?)\n<\/question>/)![1], phrasings: ["الزعفران", "ب", "ج", "د"], fatwa: false, unclear: false, asksRuling: false, distress: false, needsEvidence: false, scope: "on_topic", otherScience: null, ...sort })
    : b.system.startsWith("Score") ? json({ scores: [...user.matchAll(/<passage /g)].map(() => 3) })
    : b.system.startsWith("You compare") ? json({ questionParts: [], passageParts: [], differences: [], match: "none", chunkId: null, ...exact })
    : b.system.startsWith("You check") ? json({ claims: [...user.matchAll(/<claim index="(\d+)"/g)].map((x) => ({ index: Number(x[1]), verdict: "supported", statesRuling: false, keepsConditions: true })), names: [], hadith: [], fatwa: false })
    : answer ? answer(b)
    : [{ type: "text", text: LONG, citations: [{ type: "search_result_location", source: first!.source, title: first!.title, cited_text: "نص", search_result_index: 0, start_block_index: 0, end_block_index: 1 }] }];
  const isAnswer = !/^(You|Score)/.test(b.system);
  return new Response(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "x", content, stop_reason: isAnswer ? stop : "end_turn", stop_sequence: null,
    usage: { input_tokens: 1000, output_tokens: 100 } }), { headers: { "content-type": "application/json" } });
};

let route: typeof import("@/app/api/ask/route").POST;
let book: number;
let fiqh: number;
let lesson: { id: number };
beforeAll(async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "test");
  vi.stubEnv("DAILY_QUESTION_LIMIT", "3");
  vi.stubGlobal("fetch", claude);
  vi.resetModules();
  route = (await import("@/app/api/ask/route")).POST;
  book = await hostBook(BOOK, "الزعفران");
  fiqh = await hostBook(FIQH, "القرنفل");
  lesson = await transcribedLesson();
});
beforeEach(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", "test");
  vi.stubGlobal("fetch", claude);
  sent.length = 0;
  [sort, exact, answer, stop, down] = [{}, {}, null, "end_turn", false];
});

const send = (o: object = {}, h?: Record<string, string>) => route(post("/api/ask", { question: "ما معنى الزعفران؟", place: { kind: "book", id: book, position: 3 }, ...o }, h));
async function ask(o: object = {}) {
  const r = await send(o);
  expect(r.status).toBe(200);
  const lines = (await r.text()).trim().split("\n").map((l) => JSON.parse(l));
  return { stages: lines.filter((l) => l.stage).map((l) => l.stage), ...lines.at(-1) };
}
const answerCall = () => sent.find((b) => !/^(You|Score)/.test(b.system))!;

describe("asking", () => {
  it("refuses other sites, guests, bad questions and unknown places", async () => {
    expect((await send({}, { origin: "https://evil.example" })).status).toBe(403);
    expect((await send()).status).toBe(401);
    await signIn("سائل أول");
    expect((await send({ question: "س" })).status).toBe(400);
    expect((await send({ question: "س".repeat(1001) })).status).toBe(400);
    expect((await send({ place: { kind: "book", id: 99_999_999 } })).status).toBe(404);
  });
  it("answers with a citation, saves the exchange and its cost, and continues the conversation", async () => {
    const user = await signIn("سائل ثان");
    const a = await ask();
    expect(a).toMatchObject({ outcome: "answered", generated: true, stages: ["searching", "checking"] });
    expect(a.blocks[0]).toMatchObject({ text: LONG, citations: [{ n: 1, kind: "app", href: expect.stringMatching(/^\/learn\/book\/.*\?p=\d+$/) }] });
    const saved = await one<{ cost: number; outcome: string }>("select cost_usd::float8 cost, outcome from messages where user_id = $1 and role = 'assistant'", [user]);
    expect(saved.outcome).toBe("answered");
    expect(saved.cost).toBeGreaterThan(0);

    sent.length = 0;
    const b = await ask({ conversationId: a.conversationId });
    expect(b.conversationId).toBe(a.conversationId);
    expect(JSON.stringify(sent[0])).toContain("user: ما معنى الزعفران؟");
    // the same conversation cannot be carried to another place
    expect((await ask({ conversationId: a.conversationId, place: { kind: "lesson", id: lesson.id, position: 12 } })).conversationId).not.toBe(a.conversationId);
    // three a day in this test
    expect(await (await send()).json()).toEqual({ error: "limit" });
  });
  it("slows down a flood and stops at the monthly budget", async () => {
    const user = await signIn("مكثر");
    for (let i = 0; i < 6; i++) await send({ question: "س" });
    expect((await send()).status).toBe(429);
    const other = await signIn("بعد الميزانية");
    const c = await one<{ id: string }>("insert into conversations (user_id, topic_id) select $1, id from sciences where is_topic limit 1 returning id", [user]);
    await asService((q) => q("insert into messages (conversation_id, user_id, role, blocks, cost_usd) values ($1, $2, 'assistant', '[]', 1000)", [c.id, user]));
    expect(other).not.toBe(user);
    expect(await (await send()).json()).toEqual({ error: "budget" });
    await asService((q) => q("delete from messages where cost_usd = 1000"));
  });
  it("a failure is reported plainly and does not use up a question", async () => {
    const user = await signIn("سيئ الحظ");
    vi.spyOn(console, "error").mockImplementation(() => {});
    down = true;
    expect(await ask()).toMatchObject({ outcome: "error", blocks: [] });
    down = false;
    stop = "max_tokens";
    expect(await ask()).toMatchObject({ outcome: "error" });
    expect((await one<{ n: number }>("select coalesce(sum(questions), 0)::int n from daily_usage where user_id = $1", [user])).n).toBe(0);
  });
  it("continues when the model pauses", async () => {
    await signIn("صبور");
    let n = 0;
    answer = () => {
      stop = n++ ? "end_turn" : "pause_turn";
      return [{ type: "text", text: n === 1 ? "" : "لم أجد جوابًا موثقًا", citations: null }];
    };
    expect(await ask()).toMatchObject({ outcome: "no_reliable_source", generated: false });
    expect(n).toBeGreaterThan(1);
  });
});

describe("where the question is asked", () => {
  it("a lesson sends its transcript and time", async () => {
    await signIn("مستمع");
    sort = { phrasings: ["الياقوت"] };
    const a = await ask({ question: "ما الياقوت؟", place: { kind: "lesson", id: lesson.id, position: 65 } });
    expect(a.blocks[0].citations[0].href).toContain(`/learn/lesson/${lesson.id}?t=`);
    expect(JSON.stringify(sent[0])).toContain("الموضع: ١:٠٥");
  });
  it("a science answers 'what next' from the learner's own path", async () => {
    await signIn("سالك");
    sort = { scope: "roadmap" };
    const { id } = await one<{ id: number }>("select id from sciences where slug = 'nahw'");
    const a = await ask({ place: { kind: "science", id } });
    expect(a.nearby[0].href).toMatch(/^\/learn\//);
    sort = { scope: "other_science", otherScience: "sarf" };
    expect((await ask({ place: { kind: "science", id } })).science).toMatchObject({ slug: "sarf" });
    const strict = await one<{ id: number }>("select id from sciences where slug = 'ayat-alahkam'");
    expect((await send({ place: { kind: "science", id: strict.id } })).status).toBe(404);
  });
  it("in الفقه stays inside the open book and never gets web tools", async () => {
    await signIn("متفقه");
    await asService((q) => q("update trusted_sources set enabled = true, approved_by = 'اختبار' where access = 'web'"));
    sort = { asksRuling: true };
    expect(await ask({ place: { kind: "book", id: fiqh, position: 2 }, wider: true })).toMatchObject({ outcome: "fatwa_declined", generated: false, blocks: [{ text: expect.stringContaining(m.replies.noExact) }] });
    sort = {};
    const a = await ask({ place: { kind: "book", id: fiqh, position: 2 }, wider: true });
    expect(a.generated).toBe(true);
    expect(answerCall().tools).toBeUndefined();
    expect(JSON.stringify(answerCall())).not.toContain("الزعفران.");
  });
  it("outside الفقه uses only the sites approved for the topic", async () => {
    await signIn("باحث");
    await asService((q) => q("insert into trusted_source_topics (source_id, science_id) select t.id, s.id from trusted_sources t, sciences s where t.host = 'www.alukah.net' and s.is_topic and s.assistant_mode = 'topic' on conflict do nothing"));
    answer = () => [
      { type: "web_search_tool_result", tool_use_id: "a", content: [{ type: "web_search_result", url: "https://www.alukah.net/a", title: "مقال", encrypted_content: "", page_age: null }] },
      { type: "text", text: LONG, citations: [{ type: "web_search_result_location", url: "https://www.alukah.net/a", title: "مقال", cited_text: "نص", encrypted_index: "" }] },
    ];
    const a = await ask({ wider: true });
    expect(a.blocks[0].citations[0]).toMatchObject({ kind: "web", href: "https://www.alukah.net/a" });
    expect(answerCall().tools!.map((t) => t.allowed_domains)).toEqual([["www.alukah.net"], ["www.alukah.net"]]);
  });
});

it("says it is not ready without a key", async () => {
  await signIn("مبكر");
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  vi.resetModules();
  const { POST } = await import("@/app/api/ask/route");
  expect(await (await POST(post("/api/ask", {}))).json()).toEqual({ error: "not_ready" });
});

describe("the search vector", () => {
  const load = async (key: string) => {
    vi.stubEnv("GEMINI_API_KEY", key);
    vi.resetModules();
    return (await import("@/lib/ai/embed")).embedQuery;
  };
  it("is optional: no key, a failure or a wrong size means word search only", async () => {
    expect(await (await load(""))("x")).toBeNull();
    const embed = await load("k");
    for (const r of [() => Promise.reject(new Error("offline")), async () => new Response("", { status: 500 }), async () => Response.json({ embedding: { values: [1, 2] } })]) {
      vi.stubGlobal("fetch", r);
      expect(await embed("x")).toBeNull();
    }
    vi.stubGlobal("fetch", async () => Response.json({ embedding: { values: Array(1536).fill(0) } }));
    expect(await embed("x")).toMatch(/^\[0,0/);
  });
});
