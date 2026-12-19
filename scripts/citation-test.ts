/**
 * The first test of Phase 6 (guide 10.4): app passages and both web tools in one request.
 * Prints which of the three citation types came back. Costs a few cents. Needs ANTHROPIC_API_KEY,
 * and web search enabled in the Claude Console.
 *   pnpm ai:citations www.alukah.net
 */
import "./load-env";
import { ClaudeBrain } from "@/lib/ai/claude";
import { costUsd } from "@/lib/ai/cost";

async function main() {
  const host = process.argv[2] ?? "www.alukah.net";
  const brain = new ClaudeBrain();
  const a = await brain.answer({
    mode: "topic", history: [], fixes: [], webHosts: [host], question: "ما تعريف علم النحو؟ ابدأ بالمقطع المرفق، ثم ابحث في المراجع المعتمدة وافتح صفحة واحدة على الأقل واستشهد بها.",
    context: { topic: "اللغة العربية", science: "النحو", stage: "المرحلة الأولى", stageNumber: 1, place: "نص تجريبي", placeKind: "book", at: null, nearby: "" },
    passages: [{ id: 1, resourceId: 1, resourceSlug: "x", resourceTitle: "مقطع تجريبي", person: null, lessonId: null, startS: null, seq: 1, pageLabel: "1", volume: null, heading: null, auto: false,
      content: "نص تجريبي: النحو في هذا المقطع هو العلم الذي يُعرف به حال أواخر الكلم." }],
  });
  const cites = a.blocks.flatMap((b) => b.citations);
  console.log(a.blocks.map((b) => b.text).join(""), "\n");
  console.table(cites.map((c) => ({ kind: c.kind, where: c.chunkId ?? c.url, opened: c.url ? Boolean(a.webPages[c.url]) : "", quote: c.quote.slice(0, 60) })));
  console.log("app citations:", cites.filter((c) => c.kind === "app").length, "| web citations:", cites.filter((c) => c.kind === "web").length,
    "| wrong host:", cites.filter((c) => c.url && new URL(c.url).hostname !== host).length, "| cost: $" + costUsd(brain.usage()).toFixed(4));
}
void main();
