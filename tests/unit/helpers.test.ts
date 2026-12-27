import { expect, it } from "vitest";
import ar from "@/messages/ar.json";
import { clock, count, digits, fmt, latin } from "@/lib/i18n";

it("counts in Arabic", () => {
  expect([1, 2, 3, 10, 11, 100, 103].map((n) => count(n, "stage"))).toEqual(["مرحلة واحدة", "مرحلتان", "٣ مراحل", "١٠ مراحل", "١١ مرحلة", "١٠٠ مرحلة", "١٠٣ مراحل"]);
});
it("formats times, digits and templates", () => {
  expect(clock(3725)).toBe("١:٠٢:٠٥");
  expect(clock(65)).toBe("١:٠٥");
  expect(latin(digits("446"))).toBe("446");
  expect(fmt("اختر {n} من {m}", { n: 1, m: 3 })).toBe("اختر ١ من ٣");
});
it("has no empty interface string", () => {
  const walk = (o: object, path = ""): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? (v.trim() ? [] : [`${path}${k}`]) : walk(v, `${path}${k}.`)));
  expect(walk(ar)).toEqual([]);
});
it("never mentions the removed assistant", () => {
  // the author's own words about the role of a teacher stay
  expect(JSON.stringify(ar)).not.toMatch(/المساعد|مساعد فهم|المعل[ّ]م|اسأل|الذكاء|مولّد|فتاوى/);
});
