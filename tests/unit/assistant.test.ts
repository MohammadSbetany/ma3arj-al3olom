import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { mapAnswer } from "@/lib/ai/claude";
import { costUsd } from "@/lib/ai/cost";
import { runFlow, type FlowInput, type Store } from "@/lib/ai/flow";
import type { Answer, Brain, Classification, Passage, Review } from "@/lib/ai/types";
import { m } from "@/lib/i18n";

const P = (id: number, o: Partial<Passage> = {}): Passage => ({
  id, resourceId: 1, resourceSlug: "book", resourceTitle: "كتاب تجريبي", person: "مؤلف تجريبي", lessonId: null, startS: null, seq: id, pageLabel: String(id),
  volume: null, heading: "باب تجريبي", content: `نص تجريبي رقم ${id} فيه كلام طويل يكفي للاستشهاد به في هذا الاختبار`, auto: false, ...o,
});
const LONG = "هذه فقرة تجريبية طويلة بما يكفي لتعد فقرة لها معنى وتحتاج إلى استشهاد.";
const cited = (text: string, id = 1) => ({ text, citations: [{ n: 0, kind: "app" as const, chunkId: id, title: "كتاب تجريبي", quote: "نص تجريبي" }] });
const base: Classification = { question: "سؤال تجريبي", phrasings: ["سؤال"], fatwa: false, unclear: false, asksRuling: false, distress: false, needsEvidence: false, scope: "on_topic", otherScience: null };
const okReview = (claims: number[], o: Partial<Review["claims"][number]> = {}): Review => ({
  claims: claims.map((index) => ({ index, verdict: "supported", statesRuling: false, keepsConditions: true, ...o })), names: [], hadith: [], fatwa: false,
});

function setup(o: { c?: Partial<Classification>; answers?: Answer[]; reviews?: Review[]; exact?: Awaited<ReturnType<Brain["exactMatch"]>>; scores?: number[]; found?: Passage[]; open?: Passage[]; quran?: boolean; input?: Partial<FlowInput> } = {}) {
  const answers = [...(o.answers ?? [{ blocks: [cited(LONG)], webPages: {} }])];
  const reviews = [...(o.reviews ?? [okReview([0])])];
  const brain = {
    classify: vi.fn(async () => ({ ...base, ...o.c })),
    score: vi.fn(async (_: string, ps: Passage[]) => ps.map((_, i) => o.scores?.[i] ?? 3)),
    exactMatch: vi.fn(async () => o.exact ?? { match: "none" as const, chunkId: null, differences: [], questionParts: [], passageParts: [] }),
    answer: vi.fn(async () => (answers.length > 1 ? answers.shift()! : answers[0])),
    review: vi.fn(async () => (reviews.length > 1 ? reviews.shift()! : reviews[0])),
    usage: () => [],
  };
  const store = {
    openPassages: vi.fn(async () => o.open ?? []), search: vi.fn(async () => o.found ?? [P(1), P(2), P(3)]),
    nextStep: async () => ({ science: "النحو", item: "كتاب تجريبي", href: "/learn/book/book" }),
    isQuran: async () => o.quran ?? true, contains: async (hay: string, n: string) => hay.includes(n),
    sciences: async () => [{ slug: "sarf", title: "الصرف" }],
  } satisfies Store;
  const input: FlowInput = {
    question: "سؤال تجريبي", mode: "topic", history: [], webHosts: ["www.alukah.net"], wider: false, alreadyClarified: false,
    context: { topic: "اللغة العربية", science: "النحو", stage: "المرحلة الأولى", stageNumber: 1, place: "كتاب تجريبي", placeKind: "book", at: null, nearby: "" }, ...o.input,
  };
  return { brain, store, run: () => runFlow(input, brain, store) };
}
const fiqh = { mode: "explain_only" as const };

describe("no fatwas", () => {
  it("stops before searching or calling the answer model", async () => {
    const s = setup({ c: { fatwa: true } });
    const r = await s.run();
    expect(r).toMatchObject({ outcome: "fatwa_declined", generated: false });
    expect(r.blocks[0].text).toBe(m.replies.fatwa);
    expect(s.store.search).not.toHaveBeenCalled();
    expect(s.brain.answer).not.toHaveBeenCalled();
  });
  it("treats a ruling question outside fiqh as a fatwa request even if the classifier missed it", async () => {
    expect((await setup({ c: { asksRuling: true } }).run()).outcome).toBe("fatwa_declined");
  });
  it("discards a finished answer that turns out to be a fatwa, without a second try", async () => {
    const s = setup({ reviews: [{ ...okReview([0]), fatwa: true }] });
    expect((await s.run()).blocks[0].text).toBe(m.replies.fatwa);
    expect(s.brain.answer).toHaveBeenCalledTimes(1);
  });
  it("puts safety before everything", async () => {
    expect((await setup({ c: { distress: true, fatwa: true } }).run()).blocks[0].text).toBe(m.replies.distress);
  });
});

describe("the exact-match rule in fiqh", () => {
  const ask = { asksRuling: true };
  it("answers only when one sent passage matches with no difference, and sends that passage alone", async () => {
    const s = setup({ c: ask, input: fiqh, exact: { match: "exact", chunkId: 2, differences: [], questionParts: [], passageParts: [] },
      answers: [{ blocks: [cited(LONG, 2)], webPages: {} }], reviews: [okReview([0], { statesRuling: true })] });
    expect((await s.run()).outcome).toBe("answered");
    expect((s.brain.answer.mock.calls as unknown as [{ passages: Passage[] }][])[0][0].passages.map((p) => p.id)).toEqual([2]);
  });
  it.each([
    ["says none", { match: "none" as const, chunkId: 2, differences: [] }],
    ["lists a difference", { match: "exact" as const, chunkId: 2, differences: ["شرط زائد"] }],
    ["points at a passage we never sent", { match: "exact" as const, chunkId: 99, differences: [] }],
  ])("refuses when the matcher %s", async (_, x) => {
    const s = setup({ c: ask, input: fiqh, exact: { ...x, questionParts: [], passageParts: [] } });
    const r = await s.run();
    expect(r.blocks[0].text).toContain(m.replies.noExact);
    expect(r.nearby).toHaveLength(1);
    expect(s.brain.answer).not.toHaveBeenCalled();
  });
  it("drops the whole answer if the ruling is uncited or its condition was changed", async () => {
    const exact = { match: "exact" as const, chunkId: 1, differences: [], questionParts: [], passageParts: [] };
    const altered = setup({ c: ask, input: fiqh, exact, reviews: [okReview([0], { statesRuling: true, keepsConditions: false })] });
    expect((await altered.run()).generated).toBe(false);
    const uncited = setup({ c: ask, input: fiqh, exact, answers: [{ blocks: [{ text: LONG, citations: [] }], webPages: {} }], reviews: [okReview([0], { statesRuling: true })] });
    expect((await uncited.run()).generated).toBe(false);
  });
  it("never offers the web tools, and rejects a web citation", async () => {
    const web = { blocks: [{ text: LONG, citations: [{ n: 0, kind: "web" as const, url: "https://www.alukah.net/x", title: "x", quote: "y" }] }], webPages: { "https://www.alukah.net/x": "y" } };
    const s = setup({ input: { ...fiqh, wider: true }, c: { needsEvidence: true }, answers: [web] });
    const r = await s.run();
    expect((s.brain.answer.mock.calls as unknown as [{ webHosts: string[] }][])[0][0].webHosts).toEqual([]);
    expect(r.blocks[0].text).toBe(m.replies.notInBook);
  });
});

describe("nothing untraceable is shown", () => {
  const second = `${LONG} فقرة ثانية.`;
  it("retries once with the reasons, then removes what is still unsupported", async () => {
    const a: Answer = { blocks: [cited(`${LONG}\n\n`), { text: second, citations: [] }], webPages: {} };
    const s = setup({ answers: [a], reviews: [okReview([0, 1])] });
    const r = await s.run();
    expect(s.brain.answer).toHaveBeenCalledTimes(2);
    expect((s.brain.answer.mock.calls as unknown as [{ fixes: string[] }][])[1][0].fixes).toContain("فقرة بلا استشهاد");
    expect(r.outcome).toBe("partial");
    expect(r.blocks.map((b) => b.text)).toEqual([LONG]);
  });
  it.each([
    ["a passage that was not sent", { blocks: [cited(LONG, 77)], webPages: {} }, okReview([0]), true],
    ["a site that is not approved", { blocks: [{ text: LONG, citations: [{ n: 0, kind: "web" as const, url: "https://majles.alukah.net/t1", title: "t", quote: "q" }] }], webPages: { "https://majles.alukah.net/t1": "q" } }, okReview([0]), true],
    ["a link that was not in the results", { blocks: [{ text: LONG, citations: [{ n: 0, kind: "web" as const, url: "https://www.alukah.net/none", title: "t", quote: "q" }] }], webPages: {} }, okReview([0]), true],
    ["an altered aya", { blocks: [cited(`${LONG} ﴿نص تجريبي﴾`)], webPages: {} }, okReview([0]), false],
    ["a name missing from the source", { blocks: [cited(`${LONG} قاله فلان التجريبي`)], webPages: {} }, { ...okReview([0]), names: ["فلان التجريبي"] }, true],
    ["a claim the source only partly supports", { blocks: [cited(LONG)], webPages: {} }, okReview([0], { verdict: "partial" }), true],
    ["a claim the reviewer skipped", { blocks: [cited(LONG)], webPages: {} }, okReview([]), true],
  ])("rejects %s", async (_, a, review, quran) => {
    const r = await setup({ answers: [a], reviews: [review], quran }).run();
    expect(r).toMatchObject({ outcome: "no_reliable_source", generated: false });
  });
  it("says so when nothing relevant is found and no outside reference is approved", async () => {
    const s = setup({ scores: [0, 1, 1], input: { webHosts: [] } });
    const r = await s.run();
    expect(r.blocks[0].text).toBe(m.replies.noSource);
    expect(s.brain.answer).not.toHaveBeenCalled();
  });
  it("can cite the page that is open now", async () => {
    const r = await setup({ open: [P(1)], found: [P(1)] }).run();
    expect(r).toMatchObject({ outcome: "answered", chunkIds: [1] });
    // in fiqh it is sent once, not twice
    expect((await setup({ open: [P(1)], found: [P(1), P(2)], input: fiqh }).run()).chunkIds).toEqual([1, 2]);
  });
  it("uses the app's own sources first", async () => {
    const hosts = (s: ReturnType<typeof setup>) => (s.brain.answer.mock.calls as unknown as [{ webHosts: string[] }][])[0][0].webHosts;
    const enough = setup();
    await enough.run();
    expect(hosts(enough)).toEqual([]);
    const wider = setup({ input: { wider: true } });
    await wider.run();
    expect(hosts(wider)).toEqual(["www.alukah.net"]);
  });
  it("sends at most four passages from one chapter and ten in all", async () => {
    const many = [...Array(8)].map((_, i) => P(i + 1)).concat([...Array(20)].map((_, i) => P(100 + i, { heading: `باب ${i}` })));
    const s = setup({ found: many });
    await s.run();
    const sent = (s.brain.answer.mock.calls as unknown as [{ passages: Passage[] }][])[0][0].passages;
    expect(sent).toHaveLength(10);
    expect(sent.filter((p) => p.heading === "باب تجريبي")).toHaveLength(4);
  });
});

describe("other replies", () => {
  it("points an off-topic question to its science", async () => {
    const r = await setup({ c: { scope: "other_science", otherScience: "sarf" } }).run();
    expect(r).toMatchObject({ outcome: "off_topic", science: { slug: "sarf" } });
  });
  it("asks for clarification once only", async () => {
    expect((await setup({ c: { unclear: true } }).run()).blocks[0].text).toBe(m.replies.clarify);
    expect((await setup({ c: { unclear: true }, input: { alreadyClarified: true } }).run()).outcome).toBe("answered");
  });
  it("answers 'what next' from the roadmap", async () => {
    expect((await setup({ c: { scope: "roadmap" } }).run()).nearby[0].href).toBe("/learn/book/book");
  });
});

describe("reading the model's answer", () => {
  it("maps the three citation types and drops talk before the last tool call", () => {
    const content = [
      { type: "text", text: "سأبحث الآن", citations: null },
      { type: "web_search_tool_result", tool_use_id: "a", content: [{ type: "web_search_result", url: "https://www.alukah.net/a", title: "أ", encrypted_content: "", page_age: null }] },
      { type: "web_fetch_tool_result", tool_use_id: "b", content: { type: "web_fetch_result", url: "https://www.alukah.net/b", retrieved_at: null, content: { type: "document", title: "ب", citations: null, source: { type: "text", media_type: "text/plain", data: "صفحة كاملة" } } } },
      { type: "text", text: "جواب", citations: [
        { type: "search_result_location", source: "chunk:1", title: "t", cited_text: "q", search_result_index: 0, start_block_index: 0, end_block_index: 1 },
        { type: "web_search_result_location", url: "https://www.alukah.net/a", title: "أ", cited_text: "q", encrypted_index: "" },
        { type: "char_location", cited_text: "q", document_index: 0, document_title: "ب", start_char_index: 0, end_char_index: 1, file_id: null }] },
    ] as unknown as Anthropic.ContentBlock[];
    const r = mapAnswer(content, [P(1)]);
    expect(r.blocks).toHaveLength(1);
    expect(r.blocks[0].citations.map((c) => c.chunkId ?? c.url)).toEqual([1, "https://www.alukah.net/a", "https://www.alukah.net/b"]);
    expect(r.webPages["https://www.alukah.net/b"]).toBe("صفحة كاملة");
  });
  it("adds up the cost", () => {
    expect(costUsd([{ model: "claude-sonnet-5-5", input: 1e6, output: 1e5, searches: 2 }])).toBeCloseTo(3.02);
  });
});
