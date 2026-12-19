/**
 * Two ways to run:
 *  - cloud: Supabase login and DATABASE_URL (the real deployment)
 *  - local: no accounts needed. A small Postgres runs inside the app (PGlite, folder .data/) with the same
 *    migrations, the same row policies and the same seed. Never available on a public host.
 */
export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
export const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
export const hasSupabase = Boolean(supabaseUrl && supabaseAnonKey);
export const hasRemoteDb = Boolean(process.env.DATABASE_URL);
export const onPublicHost = Boolean(process.env.VERCEL);

export const isLocalMode = !hasSupabase && !hasRemoteDb && !onPublicHost;

export function assertConfigured() {
  if (isLocalMode || (hasSupabase && hasRemoteDb)) return;
  throw new Error(
    "Incomplete configuration: set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and DATABASE_URL together (see SETUP.md).",
  );
}

export const ai = {
  anthropic: Boolean(process.env.ANTHROPIC_API_KEY),
  gemini: Boolean(process.env.GEMINI_API_KEY),
  answerModel: process.env.ANSWER_MODEL || "claude-sonnet-5-5",
  smallModel: process.env.SMALL_MODEL || "claude-haiku-5-5",
  embeddingModel: "gemini-embedding-2",
  dailyLimit: Number(process.env.DAILY_QUESTION_LIMIT || 20),
  monthlyBudgetUsd: Number(process.env.MONTHLY_AI_BUDGET_USD || 20),
};
