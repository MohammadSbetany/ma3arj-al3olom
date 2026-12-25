import { fmt, m } from "../i18n";
import { hrefOf, placeOf } from "./places";
import type { Answer, AnswerInput, Block, Brain, Mode, Nearby, Passage, Result, StudentContext } from "./types";
import { ayat, claimsOf, FIX, number, paragraphs, reviewProblems, ruleProblems, saysNotFound, type Para, type Sent } from "./verify";

/** What the flow needs from the database. */
export interface Store {
  /** open page or current two minutes: always sent in explain_only mode */
  openPassages(): Promise<Passage[]>;
  search(phrasings: string[]): Promise<Passage[]>;
  nextStep(): Promise<{ science: string; item: string | null; href: string | null }>;
  isQuran(text: string): Promise<boolean>;
  /** does `needle` appear in `hay`, after ar_norm() on both? */
  contains(hay: string, needle: string): Promise<boolean>;
  sciences(): Promise<{ slug: string; title: string }[]>;
}
export type FlowInput = {
  question: string; mode: Mode; context: StudentContext; history: AnswerInput["history"]; webHosts: string[]; wider: boolean; alreadyClarified: boolean;
};

const plain = (text: string): Block[] => [{ text, citations: [] }];
const fixed = (outcome: Result["outcome"], text: string, more: Partial<Result> = {}): Result => ({ outcome, blocks: plain(text), nearby: [], generated: false, chunkIds: [], ...more });
const FATWA = () => fixed("fatwa_declined", m.replies.fatwa);

/** Guide 10.3. Nothing is returned that has not passed 10.6. */
export async function runFlow(i: FlowInput, brain: Brain, store: Store, onStage: (s: "searching" | "checking") => void = () => {}): Promise<Result> {
  const { mode, context } = i;
  const explain = mode === "explain_only";
  const c = await brain.classify({ question: i.question, mode, context, history: i.history, sciences: await store.sciences() });

  if (c.distress) return fixed("answered", m.replies.distress);
  if (c.fatwa) return FATWA();
  // a question about a ruling outside fiqh is a fatwa request, whatever else the classifier said
  if (c.asksRuling && !explain) return FATWA();
  if (c.unclear && !i.alreadyClarified) return fixed("partial", m.replies.clarify);
  if (c.scope === "greeting") return fixed("answered", m.replies.greeting);
  if (c.scope === "roadmap") {
    const n = await store.nextStep();
    return fixed("answered", n.item ? fmt(m.replies.roadmapNext, { science: n.science, item: n.item }) : fmt(m.replies.roadmapDone, { science: n.science }),
      { nearby: n.item && n.href ? [{ title: n.item, place: "", href: n.href }] : [] });
  }
  if (c.scope === "other_science" || c.scope === "not_islamic") {
    const other = (await store.sciences()).find((s) => s.slug === c.otherScience);
    return fixed("off_topic", other ? fmt(m.replies.offTopic, { topic: context.topic, other: other.title }) : fmt(m.replies.offTopicPlain, { topic: context.topic }),
      other ? { science: other } : {});
  }

  onStage("searching");
  const open = await store.openPassages();
  const isOpen = (p: Passage) => open.some((o) => o.id === p.id);
  // in fiqh the open text is always sent, so it is not ranked again; elsewhere it counts like any other result
  const found = (await store.search([c.question, ...c.phrasings])).filter((p) => !explain || !isOpen(p)).slice(0, 40);
  const ranked = await rank(c.question, found, brain);
  const passages = explain ? [...open.slice(0, 4), ...ranked].slice(0, 10) : ranked;
  const nearby = near(ranked.length ? ranked : [...open, ...found.filter((p) => !isOpen(p))]);
  const sentIds = passages.map((p) => p.id);
  const none = () => explain
    ? fixed("no_reliable_source", context.placeKind === "lesson" ? m.replies.notInLesson : m.replies.notInBook, { nearby, chunkIds: sentIds })
    : fixed("no_reliable_source", m.replies.noSource, { nearby, chunkIds: sentIds });

  let use = passages;
  if (explain && c.asksRuling) {
    const refuse = () => fixed("fatwa_declined", nearby.length ? `${m.replies.noExact}\n\n${m.replies.noExactEnd}` : m.replies.noExactNone, { nearby: nearby.slice(0, 1), chunkIds: sentIds });
    if (!passages.length) return refuse();
    const x = await brain.exactMatch(c.question, passages);
    const hit = passages.find((p) => p.id === x.chunkId);
    if (x.match !== "exact" || x.differences.length || !hit) return refuse();
    use = [hit];
  }

  // outside references: never in fiqh, and only when the app's own sources are not enough
  const direct = ranked.length >= 3;
  const hosts = !explain && (i.wider || c.needsEvidence || !direct) ? i.webHosts : [];
  if (!use.length && !hosts.length) return none();

  let fixes: string[] = [];
  let best: Para[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const a = await brain.answer({ mode, question: c.question, history: i.history, context, passages: use, webHosts: hosts, fixes });
    onStage("checking");
    const r = await check(a, { mode, passages: use, hosts, webPages: a.webPages }, c.question, brain, store);
    if (r.fatwa) return FATWA();
    if (r.rulingBroken) return none();
    best = r.good;
    if (!r.problems.length) break;
    fixes = r.problems;
  }
  const real = best.filter((p) => p.citations.length > 0);
  if (!real.length) return none();
  const trimmed = fixes.length > 0 && best.length > 0;
  return {
    outcome: trimmed ? "partial" : "answered", generated: true, nearby: [], chunkIds: sentIds,
    blocks: number(best, (cit) => {
      const p = cit.kind === "app" ? use.find((x) => x.id === cit.chunkId) : undefined;
      return p ? { place: placeOf(p), href: hrefOf(p) } : { href: cit.url };
    }),
  };
}

async function rank(question: string, ps: Passage[], brain: Brain): Promise<Passage[]> {
  if (!ps.length) return [];
  const s = await brain.score(question, ps);
  const per = new Map<string, number>();
  return ps.map((p, n) => ({ p, s: s[n] ?? 0, n })).filter((x) => x.s >= 2).sort((a, b) => b.s - a.s || a.n - b.n)
    .filter(({ p }) => {
      const k = p.lessonId ? `l${p.lessonId}` : `b${p.resourceId}|${p.heading}`;
      per.set(k, (per.get(k) ?? 0) + 1);
      return per.get(k)! <= 4;
    }).slice(0, 10).map((x) => x.p);
}

const near = (ps: Passage[]): Nearby[] => ps.slice(0, 3).map((p) => ({ title: p.resourceTitle, place: placeOf(p), href: hrefOf(p) }));

async function check(a: Answer, sent: Sent, question: string, brain: Brain, store: Store) {
  const ps = paragraphs(a.blocks).filter((p) => !saysNotFound(p.text));
  const bad = ps.map((p) => ruleProblems(p, sent));
  const claims = claimsOf(ps, sent);
  const review = claims.length ? await brain.review({ mode: sent.mode, question, claims }) : { claims: [], names: [], hadith: [], fatwa: false };
  if (review.fatwa) return { fatwa: true, rulingBroken: false, good: [], problems: [] };

  const byIndex = new Map(claims.map((c) => [c.index, c]));
  let rulingBroken = false;
  for (const [n, p] of ps.entries()) {
    const claim = byIndex.get(n);
    if (claim) bad[n].push(...reviewProblems(n, review, sent.mode));
    const ruling = review.claims.find((x) => x.index === n)?.statesRuling;
    // in fiqh an uncited or altered ruling throws the whole answer away
    if (sent.mode === "explain_only" && ruling && (bad[n].includes("uncited") || bad[n].includes("ruling_altered"))) rulingBroken = true;
    for (const t of ayat(p.text)) if (!(await store.isQuran(t))) bad[n].push("quran");
    const src = (claim?.sources ?? []).join("\n");
    for (const name of review.names) if (p.text.includes(name) && !(await store.contains(src, name))) bad[n].push("name");
    for (const h of review.hadith) if (p.text.includes(h) && !(await store.contains(src, h))) bad[n].push("hadith");
  }
  return {
    fatwa: false, rulingBroken, good: ps.filter((_, n) => !bad[n].length),
    problems: [...new Set(bad.flat())].map((k) => FIX[k] ?? k),
  };
}
