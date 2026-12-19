/** Everything the assistant passes between its steps. No dependency on a provider, so the flow can be tested offline. */

export type Mode = "topic" | "explain_only";

export type Passage = {
  id: number; resourceId: number; resourceSlug: string; resourceTitle: string; person: string | null; lessonId: number | null;
  startS: number | null; seq: number | null; pageLabel: string | null; volume: string | null; heading: string | null; content: string;
  auto: boolean;
};

export type Citation = { n: number; kind: "app" | "web"; chunkId?: number; url?: string; title: string; quote: string; place?: string; href?: string };
export type Block = { text: string; citations: Citation[] };

export type Classification = {
  question: string; phrasings: string[]; fatwa: boolean; unclear: boolean; asksRuling: boolean; distress: boolean; needsEvidence: boolean;
  scope: "on_topic" | "supporting" | "other_science" | "not_islamic" | "roadmap" | "greeting"; otherScience: string | null;
};

export type ExactMatch = { match: "exact" | "none"; chunkId: number | null; differences: string[]; questionParts: string[]; passageParts: string[] };

/** One cited sentence or paragraph, and what its sources actually say. */
export type Claim = { index: number; text: string; sources: string[] };
export type Review = {
  claims: { index: number; verdict: "supported" | "partial" | "unsupported"; statesRuling: boolean; keepsConditions: boolean }[];
  names: string[]; hadith: string[]; fatwa: boolean;
};

export type StudentContext = {
  topic: string; science: string; stage: string; place: string; placeKind: "lesson" | "book" | "science"; at: string | null; nearby: string; stageNumber: number;
};

export type AnswerInput = {
  mode: Mode; question: string; history: { role: "user" | "assistant"; text: string }[]; context: StudentContext; passages: Passage[];
  webHosts: string[]; fixes: string[];
};
export type Answer = { blocks: Block[]; webPages: Record<string, string> };

export type Usage = { model: string; input: number; output: number; searches: number };

/** The five things a language model does for us. */
export interface Brain {
  classify(i: { question: string; mode: Mode; context: StudentContext; history: AnswerInput["history"]; sciences: { slug: string; title: string }[] }): Promise<Classification>;
  score(question: string, passages: Passage[]): Promise<number[]>;
  exactMatch(question: string, passages: Passage[]): Promise<ExactMatch>;
  answer(i: AnswerInput): Promise<Answer>;
  review(i: { mode: Mode; question: string; claims: Claim[] }): Promise<Review>;
  usage(): Usage[];
}

export type Outcome = "answered" | "partial" | "no_reliable_source" | "fatwa_declined" | "off_topic" | "error";
export type Nearby = { title: string; place: string; href: string };
export type Result = { outcome: Outcome; blocks: Block[]; nearby: Nearby[]; science?: { slug: string; title: string }; generated: boolean; chunkIds: number[] };
