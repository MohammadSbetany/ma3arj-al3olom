import { afterAll, beforeAll, beforeEach } from "vitest";
import { localAccount } from "@/lib/auth";
import { asService, type Query } from "@/lib/db";
import { openLocal } from "@/lib/db/local";
import { LOCAL_COOKIE } from "@/lib/env";
import { request } from "../request";

/** The real curriculum in an in-memory database, used by everything that asks for one. */
export function withDatabase() {
  const g = globalThis as unknown as { __maarijDb?: ReturnType<typeof openLocal> };
  beforeAll(async () => {
    g.__maarijDb = openLocal(null);
    await g.__maarijDb;
  });
  afterAll(async () => {
    await (await g.__maarijDb)?.close();
    g.__maarijDb = undefined;
  });
  let ip = 0;
  beforeEach(() => {
    request.cookies.clear();
    // a new address each time, so that one test's requests never use up another's limit
    request.headers = new Headers({ host: "app.test", "x-forwarded-for": `10.0.${ip >> 8}.${ip++ & 255}` });
  });
}

export async function signIn(name: string): Promise<string> {
  const id = await localAccount(`${name}@gmail.com`);
  await asService((q) => q("update profiles set display_name = $2 where user_id = $1", [id, name]));
  request.cookies.set(LOCAL_COOKIE, id);
  return id;
}
export const one = <T>(sql: string, params: unknown[] = []): Promise<T> => asService(async (q: Query) => (await q<T>(sql, params))[0]);

/** Shows or hides the Shafi'i content, as the owner can. */
export const school = (on: boolean) => asService((q) => q("update madhhabs set enabled = $1 where slug = 'shafii'", [on]));

export const post = (path: string, body: unknown, headers: Record<string, string> = { origin: "http://app.test" }) =>
  new Request(`http://app.test${path}`, { method: "POST", headers: { host: "app.test", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
export const get = (path: string, headers: Record<string, string> = {}) => new Request(`http://app.test${path}`, { headers: { host: "app.test", ...headers } });
export const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
export const params = <T>(p: T) => ({ params: Promise.resolve(p) });

export const BOOK = "althfa-alsnya-shrh-almqdma-alajrwmya";
export const LINKED = "shrh-alajrwmya";
export const FIQH = "altfsyr-walbyan-lahkam-alqran";

/** Gives a book clearly fake text, as if the owner had recorded a permission. */
export async function hostBook(slug: string, word: string): Promise<number> {
  return asService(async (q) => {
    const [{ id }] = await q<{ id: number }>("update resources set rights = 'public_domain', rights_note = 'اختبار', text_from = 'manual', page_count = 12 where slug = $1 returning id", [slug]);
    for (let n = 1; n <= 12; n++) {
      const body = `نص تجريبي في الصفحة ${n} عن ${word}.`;
      await q("insert into book_pages (resource_id, seq, page_label, body) values ($1,$2,$3,$4)", [id, n, String(n + 100), body]);
      await q("insert into chunks (resource_id, seq_from, seq_to, page_label, heading_path, content, content_hash) values ($1,$2,$2,$3,'الباب التجريبي',$4,$5)", [id, n, String(n + 100), body, `${slug}${n}`]);
    }
    await q("insert into book_sections (resource_id, title, seq, sort) values ($1,'الباب التجريبي الأول',1,1)", [id]);
    return id;
  });
}
/** The first lesson of the first series, with a fake transcript and a known length. */
export async function transcribedLesson(): Promise<{ id: number; resource_id: number }> {
  return asService(async (q) => {
    const [l] = await q<{ id: number; resource_id: number }>("select l.id, l.resource_id from lessons l join resources r on r.id = l.resource_id join items i on i.resource_id = r.id where l.available and r.madhhab is null order by i.id, l.number limit 1");
    for (let i = 0; i < 5; i++) await q("insert into transcript_segments (lesson_id, idx, start_s, end_s, content) values ($1,$2,$3,$4,$5)", [l.id, i, i * 10, i * 10 + 10, `سَطر تجريبي رقم ${i}`]);
    await q("insert into chunks (resource_id, lesson_id, start_s, end_s, content, content_hash) values ($1,$2,0,50,'سطر تجريبي عن الياقوت',$3)", [l.resource_id, l.id, `l${l.id}`]);
    await q("update lessons set text_from = 'faqieh', duration_s = 300 where id = $1", [l.id]);
    return l;
  });
}
