import "server-only";
import { ai } from "../env";

/** Query vector from the same model that embedded the passages. null = search by words only. */
export async function embedQuery(text: string): Promise<string | null> {
  if (!ai.gemini) return null;
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${ai.embeddingModel}:embedContent`, {
    method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! }, signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ model: `models/${ai.embeddingModel}`, output_dimensionality: 1536, content: { parts: [{ text: `task: search result | query: ${text}` }] } }),
  }).catch(() => null);
  if (!r?.ok) return null;
  const v = (await r.json()).embedding?.values as number[] | undefined;
  return v?.length === 1536 ? `[${v.join(",")}]` : null;
}
