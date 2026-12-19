import ar from "@/messages/ar.json";

/** Every interface string lives in messages/ar.json. */
export const m = ar;

const nf = new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 0 });
export const num = (n: number) => nf.format(n);
export const digits = (s: string) => s.replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
export const latin = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

export function fmt(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, k) => {
    const v = vars[k];
    return typeof v === "number" ? num(v) : (v ?? "");
  });
}

export function clock(s: number): string {
  const t = Math.max(0, Math.floor(s));
  const h = Math.floor(t / 3600);
  const mm = String(Math.floor((t % 3600) / 60)).padStart(h ? 2 : 1, "0");
  return digits(`${h ? `${h}:` : ""}${mm}:${String(t % 60).padStart(2, "0")}`);
}

type Forms = { one: string; two: string; few: string; many: string };
const FORMS = {
  stage: { one: "مرحلة واحدة", two: "مرحلتان", few: "مراحل", many: "مرحلة" },
  ref: { one: "مرجع واحد", two: "مرجعان", few: "مراجع", many: "مرجعًا" },
  lesson: { one: "درس واحد", two: "درسان", few: "دروس", many: "درسًا" },
  volume: { one: "مجلد واحد", two: "مجلدان", few: "مجلدات", many: "مجلدًا" },
  hour: { one: "ساعة واحدة", two: "ساعتان", few: "ساعات", many: "ساعة" },
} satisfies Record<string, Forms>;

/** Arabic counting: 1, 2, 3-10, 11 and above. */
export function count(n: number, word: keyof typeof FORMS): string {
  const f = FORMS[word];
  if (n === 1) return f.one;
  if (n === 2) return f.two;
  const r = n % 100;
  return `${num(n)} ${r >= 3 && r <= 10 ? f.few : f.many}`;
}
