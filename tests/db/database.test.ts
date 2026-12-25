import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openLocal } from "@/lib/db/local";
import { as, newUser, service, type Db } from "./helpers";

let db: Db;
let a: string;
let b: string;
const anon = { role: "anon" } as const;
const n = async (p: Promise<{ n: number }[]>) => (await p)[0].n;

beforeAll(async () => {
  db = await openLocal(null);
  a = await newUser(db, "a@test");
  b = await newUser(db, "b@test");
});
afterAll(() => db.close());

describe("curriculum", () => {
  it("imports twice without changing anything", async () => {
    const dump = () => service(db, async (q) => JSON.stringify(await Promise.all(
      ["sciences", "stages", "step_groups", "items", "resources", "resource_links", "lessons", "people", "prerequisites"].map((t) => q(`select * from ${t} order by 1, 2`)))));
    const before = await dump();
    await db.db.exec(readFileSync("supabase/seed.sql", "utf8"));
    expect(await dump()).toBe(before);
  });
  it("an import never overrides what the owner decided", async () => {
    await service(db, (q) => q("update resources set status = 'reviewed', rights = 'link_only' where slug = (select slug from resources where status = 'published' order by id limit 1)"));
    await db.db.exec(readFileSync("supabase/seed.sql", "utf8"));
    expect(await n(service(db, (q) => q("select count(*)::int n from resources where status = 'reviewed' and rights = 'link_only'")))).toBe(1);
    await service(db, (q) => q("update resources set status = 'published', rights = 'unknown' where status = 'reviewed'"));
  });
  it("nothing without a link is published", async () => {
    expect(await n(as(db, anon, (q) => q(`select count(*)::int n from resources r
      where not exists (select 1 from resource_links where resource_id = r.id) and not exists (select 1 from lessons where resource_id = r.id)`)))).toBe(0);
  });
  it("sentences of the source book are not readable by the public", async () => {
    await expect(as(db, anon, (q) => q("select source_text from items limit 1"))).rejects.toThrow(/permission denied/);
  });
});

describe("the hidden school", () => {
  const visible = () => as(db, anon, async (q) => ({
    resources: await n(q("select count(*)::int n from resources where madhhab = 'shafii'")),
    sciences: await n(q("select count(*)::int n from sciences where madhhab = 'shafii'")),
    stages: await n(q("select count(*)::int n from stages s where not exists (select 1 from sciences c where c.id = s.science_id)")),
    items: await n(q("select count(*)::int n from items i where not exists (select 1 from resources r where r.id = i.resource_id)")),
  }));
  it("is unreachable, then appears with one switch", async () => {
    expect(await visible()).toEqual({ resources: 0, sciences: 0, stages: 0, items: 0 });
    await service(db, (q) => q("update madhhabs set enabled = true where slug = 'shafii'"));
    const on = await visible();
    expect(on.resources).toBeGreaterThan(80);
    expect(on.sciences).toBe(4);
    await service(db, (q) => q("update madhhabs set enabled = false where slug = 'shafii'"));
    expect((await visible()).resources).toBe(0);
  });
  it("is also left out of search, even for the server", async () => {
    await service(db, async (q) => {
      const [r] = await q<{ id: number }>("select id from resources where madhhab = 'shafii' and status = 'published' limit 1");
      await q("update resources set rights = 'public_domain' where id = $1", [r.id]);
      await q("insert into chunks (resource_id, seq_from, content, content_hash) values ($1, 1, 'نص تجريبي فريد زعفران', 'h1')", [r.id]);
      expect(await q("select * from search_text('زعفران')")).toHaveLength(0);
      await q("update madhhabs set enabled = true where slug = 'shafii'");
      expect(await q("select * from search_text('زعفران')")).toHaveLength(1);
      await q("update madhhabs set enabled = false where slug = 'shafii'");
      await q("delete from chunks");
      await q("update resources set rights = 'unknown' where id = $1", [r.id]);
    });
  });
});

describe("privacy", () => {
  it("a learner cannot read or change another learner's rows", async () => {
    const [l] = await service(db, (q) => q<{ id: number }>("select l.id from lessons l join resources r on r.id = l.resource_id where r.madhhab is null limit 1"));
    await as(db, { role: "user", id: a }, (q) => q("insert into notes (user_id, lesson_id, body) values ($1, $2, 'نص تجريبي')", [a, l.id]));
    expect(await as(db, { role: "user", id: b }, (q) => q("select * from notes"))).toHaveLength(0);
    expect(await as(db, { role: "user", id: b }, (q) => q("update notes set body = 'x' returning id"))).toHaveLength(0);
    await expect(as(db, { role: "user", id: b }, (q) => q("insert into notes (user_id, lesson_id) values ($1, $2)", [a, l.id]))).rejects.toThrow(/row-level security/);
    await expect(as(db, anon, (q) => q("select * from notes"))).rejects.toThrow(/permission denied/);
  });
  it("stored texts, reports and approved sources are closed to the browser roles", async () => {
    for (const t of ["transcript_segments", "book_pages", "chunks", "reports", "trusted_sources"])
      await expect(as(db, { role: "user", id: a }, (q) => q(`select * from ${t} limit 1`)), t).rejects.toThrow(/permission denied/);
  });
  it("a learner cannot make themselves an admin or spend questions for free", async () => {
    await expect(as(db, { role: "user", id: a }, (q) => q("update profiles set is_admin = true"))).rejects.toThrow(/permission denied/);
    await expect(as(db, { role: "user", id: a }, (q) => q("select take_question($1, 99)", [a]))).rejects.toThrow(/permission denied/);
  });
  it("deleting an account removes every row it owned", async () => {
    const c = await newUser(db, "c@test");
    const left = await service(db, async (q) => {
      const [s] = await q<{ id: number }>("select id from sciences where is_topic limit 1");
      const [v] = await q<{ id: string }>("insert into conversations (user_id, topic_id) values ($1, $2) returning id", [c, s.id]);
      await q("insert into messages (conversation_id, user_id, role, blocks) values ($1, $2, 'user', '[]')", [v.id, c]);
      await q("select take_question($1, 5)", [c]);
      await q("delete from auth.users where id = $1", [c]);
      return n(q(`select ((select count(*) from conversations where user_id = $1) + (select count(*) from messages where user_id = $1)
        + (select count(*) from daily_usage where user_id = $1) + (select count(*) from profiles where user_id = $1))::int n`, [c]));
    });
    expect(left).toBe(0);
  });
});

describe("owner tasks", () => {
  it("every statement in SETUP.md runs", async () => {
    const sql = readFileSync("SETUP.md", "utf8").split("## Owner tasks")[1].match(/```sql\n([\s\S]*?)```/)![1];
    const statements = sql.replace(/^--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean);
    expect(statements.length).toBeGreaterThanOrEqual(9);
    await expect(service(db, async (q) => {
      for (const s of statements) await q(s);
      throw new Error("all ran");
    })).rejects.toThrow("all ran");
  });
});

describe("progress", () => {
  it("merges two devices and keeps the newest position", async () => {
    const r = await service(db, async (q) => {
      const [l] = await q<{ id: number }>("select id from lessons where duration_s is null limit 1");
      await q("update lessons set duration_s = 100 where id = $1", [l.id]);
      await q("select save_lesson_progress($1, $2, 50, '{[0,50)}', false, '2026-01-02')", [a, l.id]);
      const [x] = await q<{ position_s: number; watched: string; completed_at: string | null }>(
        "select position_s, watched::text watched, completed_at from save_lesson_progress($1, $2, 9, '{[45,91),[500,900)}', false, '2026-01-01')", [a, l.id]);
      return x;
    });
    expect(r).toMatchObject({ position_s: 50, watched: "{[0,91)}" });
    expect(r.completed_at).not.toBeNull();
  });
});

describe("assistant data", () => {
  it("stops at the daily limit", async () => {
    const got = await service(db, async (q) => {
      const out = [];
      for (let i = 0; i < 3; i++) out.push((await q<{ ok: boolean }>("select take_question($1, 2) ok", [b]))[0].ok);
      return out;
    });
    expect(got).toEqual([true, true, false]);
  });
  it("refuses an outside reference for fiqh, and an approval without a name", async () => {
    await expect(service(db, (q) => q("insert into trusted_source_topics select t.id, s.id from trusted_sources t, sciences s where s.slug = 'fiqh' limit 1"))).rejects.toThrow(/explain_only/);
    await expect(service(db, (q) => q("update trusted_sources set enabled = true"))).rejects.toThrow(/check constraint/);
    expect(await n(service(db, (q) => q("select count(*)::int n from trusted_sources where enabled")))).toBe(0);
  });
  it("marks everything under fiqh as explain_only", async () => {
    expect(await n(service(db, (q) => q("select count(*)::int n from sciences c join sciences p on p.id = c.parent_id where p.slug = 'fiqh' and c.assistant_mode <> 'explain_only'")))).toBe(0);
  });
  it("combines vector and word search, ignoring unpublished and link-only books", async () => {
    await service(db, async (q) => {
      const [x, y] = await q<{ id: number }>("select id from resources where status = 'published' and madhhab is null and kind = 'book' order by id limit 2");
      await q("update resources set rights = 'public_domain' where id = $1", [x.id]);
      const v = `[${Array.from({ length: 1536 }, (_, i) => (i === 0 ? 1 : 0)).join(",")}]`;
      for (const r of [x, y]) await q("insert into chunks (resource_id, seq_from, content, content_hash, embedding) values ($1, 1, 'المَدْرَسَةُ التجريبيّة', 'z', $2::halfvec)", [r.id, v]);
      const hit = await q<{ chunk_id: number }>("select * from search_chunks('مدرسه تجريبيه', $1::halfvec)", [v]);
      expect(hit).toHaveLength(1);
      await q("delete from chunks");
      await q("update resources set rights = 'unknown' where id = $1", [x.id]);
    });
  });
  it("recognises a real quotation across two ayat and rejects an altered one", async () => {
    const r = await service(db, async (q) => {
      await q("insert into quran_ayat (sura, aya, content) values (900, 1, 'نص تجريبي أول'), (900, 2, 'ثم نص ثان')");
      const t = async (s: string) => (await q<{ ok: boolean }>("select quran_has($1) ok", [s]))[0].ok;
      const out = [await t("تجريبيٌّ أوّل ۝ ثم نص"), await t("تجريبي ثان"), await t("جريبي")];
      await q("delete from quran_ayat");
      return out;
    });
    expect(r).toEqual([true, false, false]);
  });
});
