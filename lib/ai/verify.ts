import type { Block, Citation, Claim, Mode, Passage, Review } from "./types";

/** A paragraph of the answer with all the citations attached to any part of it. */
export type Para = { text: string; citations: Citation[] };

const NOT_FOUND = /لم أجد جوابًا موثقًا|لم يتعرض (هذا )?(الكتاب|الدرس) لهذا/;
export const saysNotFound = (t: string) => NOT_FOUND.test(t);

export function paragraphs(blocks: Block[]): Para[] {
  const out: Para[] = [{ text: "", citations: [] }];
  for (const b of blocks) {
    const parts = b.text.split(/\n{2,}/);
    parts.forEach((t, i) => {
      if (i > 0) out.push({ text: "", citations: [] });
      const p = out[out.length - 1];
      p.text += t;
      if (t.trim()) p.citations.push(...b.citations);
    });
  }
  return out.map((p) => ({ text: p.text.trim(), citations: dedupe(p.citations) })).filter((p) => p.text);
}

const key = (c: Citation) => `${c.kind}|${c.chunkId ?? c.url}|${c.quote.slice(0, 80)}`;
const dedupe = (cs: Citation[]) => [...new Map(cs.map((c) => [key(c), c])).values()];

/** Short lead-ins and headings need no source. Anything that says something does. */
export const substantive = (t: string) => t.replace(/[#*\s]/g, "").length > 40 && !/[:：]$/.test(t.trim()) && !saysNotFound(t);

export const ayat = (t: string) => [...t.matchAll(/﴿([^﴾]+)﴾/g)].map((x) => x[1].trim());

export type Sent = { mode: Mode; passages: Passage[]; hosts: string[]; webPages: Record<string, string> };

/** Guide 10.6, checks 1, 2 and 8: pure rules, no model involved. */
export function ruleProblems(p: Para, s: Sent): string[] {
  const out: string[] = [];
  if (substantive(p.text) && !p.citations.length) out.push("uncited");
  for (const c of p.citations) {
    if (c.kind === "app") {
      if (!s.passages.some((x) => x.id === c.chunkId)) out.push("unknown_passage");
      continue;
    }
    if (s.mode === "explain_only") out.push("web_in_fiqh");
    let host = "";
    try {
      host = new URL(c.url ?? "").hostname;
    } catch {
      out.push("bad_link");
      continue;
    }
    if (!s.hosts.includes(host)) out.push("host_not_approved");
    if (!((c.url ?? "") in s.webPages)) out.push("link_not_in_results");
  }
  return [...new Set(out)];
}

/** What the reviewer sees: the whole passage or opened page, or only the short quotation when the page was not opened. */
export function sourcesOf(p: Para, s: Sent): string[] {
  return [...new Set(p.citations.map((c) => {
    if (c.kind === "app") {
      const x = s.passages.find((y) => y.id === c.chunkId);
      return x ? `${x.resourceTitle}${x.person ? ` – ${x.person}` : ""}${x.heading ? ` – ${x.heading}` : ""}${x.pageLabel ? ` – ص ${x.pageLabel}` : ""}${x.volume ? ` – ج ${x.volume}` : ""}\n${x.content}` : "";
    }
    return `${c.title}\n${s.webPages[c.url ?? ""] || c.quote}`;
  }))];
}

export const claimsOf = (ps: Para[], s: Sent): Claim[] =>
  ps.map((p, index) => ({ index, text: p.text, sources: sourcesOf(p, s) })).filter((c) => substantive(c.text) || c.sources.length > 0);

/** What the model's review adds, per paragraph. An unlisted claim counts as unsupported. */
export function reviewProblems(index: number, r: Review, mode: Mode): string[] {
  const c = r.claims.find((x) => x.index === index);
  if (!c) return ["not_reviewed"];
  const out: string[] = [];
  if (c.verdict !== "supported") out.push(c.verdict);
  if (mode === "explain_only" && c.statesRuling && !c.keepsConditions) out.push("ruling_altered");
  return out;
}

export const FIX: Record<string, string> = {
  uncited: "فقرة بلا استشهاد", unknown_passage: "استشهاد بمقطع لم يُرسل", web_in_fiqh: "مرجع خارجي في قسم الفقه", bad_link: "رابط غير صحيح",
  host_not_approved: "موقع غير معتمد", link_not_in_results: "رابط لم يرد في نتائج البحث", partial: "معلومة لا يذكر المصدر إلا بعضها",
  unsupported: "معلومة لا يذكرها المصدر المستشهد به", not_reviewed: "معلومة لم يمكن التحقق منها", quran: "نص بين قوسي الآيات لا يطابق المصحف",
  name: "اسم أو رقم لم يرد في المصدر المستشهد به", hadith: "نص حديث أو درجته لم ترد في المصدر المستشهد به",
};

/** Numbers citations in reading order and attaches where each one opens. */
export function number(ps: Para[], place: (c: Citation) => Pick<Citation, "place" | "href">): Block[] {
  const seen = new Map<string, number>();
  return ps.map((p) => ({
    text: p.text,
    citations: p.citations.map((c) => {
      const k = c.kind === "app" ? `a${c.chunkId}` : `w${c.url}`;
      if (!seen.has(k)) seen.set(k, seen.size + 1);
      return { ...c, ...place(c), n: seen.get(k)! };
    }).filter((c, i, all) => all.findIndex((x) => x.n === c.n) === i),
  }));
}
