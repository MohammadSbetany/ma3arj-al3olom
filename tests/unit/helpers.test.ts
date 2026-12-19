import { expect, it } from "vitest";
import ar from "@/messages/ar.json";
import { clock, count, digits, fmt, latin } from "@/lib/i18n";
import { paragraphs } from "@/lib/ai/verify";

it("counts in Arabic", () => {
  expect([1, 2, 3, 10, 11, 100, 103].map((n) => count(n, "stage"))).toEqual(["مرحلة واحدة", "مرحلتان", "٣ مراحل", "١٠ مراحل", "١١ مرحلة", "١٠٠ مرحلة", "١٠٣ مراحل"]);
});
it("formats times, digits and templates", () => {
  expect(clock(3725)).toBe("١:٠٢:٠٥");
  expect(clock(65)).toBe("١:٠٥");
  expect(latin(digits("446"))).toBe("446");
  expect(fmt("اختر {n} من {m}", { n: 1, m: 3 })).toBe("اختر ١ من ٣");
});
it("keeps citations with the paragraph they belong to", () => {
  const c = { n: 0, kind: "app" as const, chunkId: 1, title: "", quote: "" };
  const p = paragraphs([{ text: "أول\n\nثان ", citations: [] }, { text: "بقية الثاني", citations: [c] }]);
  expect(p.map((x) => x.citations.length)).toEqual([0, 1]);
});
it("has no empty interface string", () => {
  const walk = (o: object, path = ""): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? (v.trim() ? [] : [`${path}${k}`]) : walk(v, `${path}${k}.`)));
  expect(walk(ar)).toEqual([]);
});
