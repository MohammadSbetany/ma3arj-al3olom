/** Builds a separate database for browser tests: the real curriculum plus clearly fake text to read and ask about. */
import { rmSync } from "node:fs";
import { openLocal } from "@/lib/db/local";

const dir = process.env.LOCAL_DB_DIR!;
async function main() {
  rmSync(dir, { recursive: true, force: true });
  const { db, close } = await openLocal(dir);
  const one = async <T>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows[0];
  const book = async (slug: string, word: string) => {
    const { id } = await one<{ id: number }>("update resources set rights = 'public_domain', rights_note = 'اختبار', text_from = 'manual', page_count = 12 where slug = $1 returning id", [slug]);
    for (let n = 1; n <= 12; n++) {
      const body = `نص تجريبي في الصفحة ${n} عن ${word}.\nسطر تجريبي ثان لا معنى له.`;
      await db.query("insert into book_pages (resource_id, seq, page_label, body, footnotes) values ($1,$2,$3,$4,$5)", [id, n, String(n + 100), body, n === 1 ? "(١) حاشية تجريبية" : null]);
      await db.query("insert into chunks (resource_id, seq_from, seq_to, page_label, heading_path, content, content_hash) values ($1,$2,$2,$3,$4,$5,$6)", [id, n, String(n + 100), n < 7 ? "الباب التجريبي الأول" : "الباب التجريبي الثاني", body, `h${n}`]);
    }
    await db.query("insert into book_sections (resource_id, title, seq, sort) values ($1,'الباب التجريبي الأول',1,1), ($1,'الباب التجريبي الثاني',7,2)", [id]);
  };
  await book(process.env.E2E_BOOK!, "الزعفران");
  await book(process.env.E2E_FIQH!, "القرنفل");
  const l = await one<{ id: number }>("select l.id from lessons l join resources r on r.id = l.resource_id join items i on i.resource_id = r.id order by i.id, l.number limit 1");
  for (let i = 0; i < 30; i++) await db.query("insert into transcript_segments (lesson_id, idx, start_s, end_s, content) values ($1,$2,$3,$4,$5)", [l.id, i, i * 10, i * 10 + 10, `سطر تجريبي رقم ${i}`]);
  await db.query("update lessons set text_from = 'faqieh', duration_s = 300 where id = $1", [l.id]);
  // the first local user is the admin, so the tests' learners must not be first
  await db.query("insert into auth.users (email) values ('owner@local')");
  await close();
}
void main();
