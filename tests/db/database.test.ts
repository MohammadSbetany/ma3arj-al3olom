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
  it("a series can change its lessons again and again, and keeps those that left for the learner's history", async () => {
    const list = await service(db, async (q) => {
      const put = (...ids: string[]) => q("select import_resource($1::jsonb)", [JSON.stringify({ slug: "x-series", kind: "video_series", title: "سلسلة", rights: "unknown", status: "draft", lessons: ids.map((id) => ({ id, title: id })) })]);
      for (const ids of [["a", "b"], ["c", "b"], ["d"], ["e", "c"], ["a"]]) await put(...ids);
      const rows = await q<{ youtube_id: string; number: number; available: boolean }>("select l.youtube_id, l.number, l.available from lessons l join resources r on r.id = l.resource_id where r.slug = 'x-series' order by l.youtube_id");
      await q("delete from resources where slug = 'x-series'");
      return rows;
    });
    expect(list.map((l) => [l.youtube_id, l.number > 0, l.available])).toEqual([["a", true, true], ["b", false, false], ["c", false, false], ["d", false, false], ["e", false, false]]);
  });
  it("nothing the book mentions is hidden, with or without a link", async () => {
    expect(await n(service(db, (q) => q("select count(*)::int n from resources r where status <> 'published' and exists (select 1 from items where resource_id = r.id)")))).toBe(0);
    expect(await as(db, anon, (q) => q("select * from pending_items((select id from sciences where slug = 'sarf'))"))).toHaveLength(0);
  });
  it("every stage has the author's own text, readable by everyone", async () => {
    expect(await n(as(db, anon, (q) => q("select count(*)::int n from stages where coalesce(btrim(author_note), '') = ''")))).toBe(0);
  });
  it("a step is either optional or required, never both", async () => {
    expect(await as(db, anon, (q) => q("select group_id from items group by group_id having count(distinct role in ('optional','reference')) > 1"))).toHaveLength(0);
  });
  it("keeps the owner's order in grammar and morphology", async () => {
    const steps = async (science: string, stage: number) => (await as(db, anon, (q) => q<{ s: string }>(
      `select string_agg(r.slug, ' ' order by i.option_no, i.sort) || case when bool_and(i.role in ('optional','reference')) then ' (optional)' else '' end s
       from items i join step_groups g on g.id = i.group_id join stages t on t.id = g.stage_id join sciences c on c.id = t.science_id join resources r on r.id = i.resource_id
       where c.slug = $1 and t.number = $2 group by g.id, g.sort order by g.sort`, [science, stage]))).map((x) => x.s);
    const history = await steps("tarikh-alnahw", 1);
    expect(history.slice(2, 4)).toEqual(["mhadra-tlkhys-mhmat-ktab-nshaa-alnhw (optional)", "nshaa-alnhw-wtarykh-ashhr-alnhaa"]);
    const one = await steps("nahw", 1);
    expect(one.slice(1, 4)).toEqual(["althfa-alsnya-shrh-almqdma-alajrwmya", "shrh-alajrwmya", "shrh-mtn-alajrwmya"]);
    expect(one.at(-1)).toBe("shrh-almqdma-alajrwmya (optional)");
    expect((await steps("nahw", 3)).filter((x) => !x.includes("optional")).at(-1)).toBe("awdh-almsalk-ila-alfya-abn-malk");
    expect((await steps("nahw", 4)).slice(3, 5)).toEqual(["alkwakb-aldrya-shrh-mtmma-alajrwmya alfwakh-aljnya-shrh-mtmma-alajrwmya shrh-alfwakh-aljnya (optional)", "shrh-alashmwny-ala-alfya-abn-malk (optional)"]);
    expect((await steps("sarf", 1))[2]).toBe("mhnk-alatfal-mn-lban-maany-lamya-alafaal shrh-lamya-alafaal fth-aqfal-lamya-alafaal shrh-lamya-alafaal");
    expect(await steps("irab-alquran", 1)).toHaveLength(1);
    expect((await steps("gharib-alhadith", 1)).filter((x) => !x.includes("optional"))).toEqual(["alnhaya-fy-ghryb-alhdyth-walathr"]);
    const notes = await as(db, anon, (q) => q<{ note: string }>("select note from step_groups where note is not null"));
    expect(notes.filter(({ note }) => note.includes("يكفي"))).toHaveLength(5);
    expect(notes).toHaveLength(16);
    expect(await as(db, anon, (q) => q("select 1 from items i join resources r on r.id = i.resource_id where r.slug = 'khzana-aladb'"))).toHaveLength(0);
    // one printed number in the book is one step
    expect((await steps("ilm-almantiq", 2)).filter((x) => !x.includes("optional"))).toHaveLength(2);
    expect(await steps("gharib-alquran", 1)).toHaveLength(1);
    expect((await steps("fiqh-madhhabi", 3))[0].split(" ")).toHaveLength(12);
    expect(await steps("fiqh-madhhabi", 4)).toHaveLength(2);
    expect((await steps("balagha", 2)).filter((x) => !x.includes("optional"))).toHaveLength(3);
    expect(await steps("ilm-altazkiya", 1)).toHaveLength(16);
    expect((await steps("tarikh-alusul", 1)).filter((x) => !x.includes("optional"))).toHaveLength(11);
    expect(await steps("madhahib-muasira", 7)).toHaveLength(3);
    // books to look things up in keep the book's numbers, because nothing in the stage is required
    for (const [science, stage] of [["takhrij", 2], ["dirasat-alasanid", 2], ["rijal", 2], ["rijal", 3], ["ilal", 3], ["nahw", 4]] as const)
      expect((await steps(science, stage)).every((x) => x.includes("optional"))).toBe(true);
  });
  it("sentences of the source book are not readable by the public", async () => {
    await expect(as(db, anon, (q) => q("select source_text from items limit 1"))).rejects.toThrow(/permission denied/);
  });
});

describe("the Shafi'i school", () => {
  const visible = () => as(db, anon, async (q) => ({
    resources: await n(q("select count(*)::int n from resources where madhhab = 'shafii'")),
    sciences: await n(q("select count(*)::int n from sciences where madhhab = 'shafii'")),
    stages: await n(q("select count(*)::int n from stages s where not exists (select 1 from sciences c where c.id = s.science_id)")),
    items: await n(q("select count(*)::int n from items i where not exists (select 1 from resources r where r.id = i.resource_id)")),
  }));
  it("is shown, and one switch makes it unreachable", async () => {
    const on = await visible();
    expect(on.resources).toBeGreaterThan(80);
    expect(on.sciences).toBe(4);
    await service(db, (q) => q("update madhhabs set enabled = false where slug = 'shafii'"));
    expect(await visible()).toEqual({ resources: 0, sciences: 0, stages: 0, items: 0 });
    await service(db, (q) => q("update madhhabs set enabled = true where slug = 'shafii'"));
  });
  it("is left out of search when off, even for the server", async () => {
    await service(db, async (q) => {
      const [r] = await q<{ id: number }>("select id from resources where madhhab = 'shafii' and status = 'published' limit 1");
      await q("update resources set rights = 'public_domain' where id = $1", [r.id]);
      await q("insert into chunks (resource_id, seq_from, content, content_hash) values ($1, 1, 'نص تجريبي فريد زعفران', 'h1')", [r.id]);
      expect(await q("select * from search_text('زعفران')")).toHaveLength(1);
      await q("update madhhabs set enabled = false where slug = 'shafii'");
      expect(await q("select * from search_text('زعفران')")).toHaveLength(0);
      await q("update madhhabs set enabled = true where slug = 'shafii'");
      await q("delete from chunks");
      await q("update resources set rights = 'unknown' where id = $1", [r.id]);
    });
  });
});

describe("privacy", () => {
  it("a learner cannot read or change another learner's rows", async () => {
    const [l] = await service(db, (q) => q<{ id: number }>("select l.id from lessons l join resources r on r.id = l.resource_id where r.madhhab is null limit 1"));
    await service(db, (q) => q("insert into notes (user_id, lesson_id, body) values ($1, $2, 'نص تجريبي')", [a, l.id]));
    expect(await as(db, { role: "user", id: a }, (q) => q("select * from notes"))).toHaveLength(1);
    expect(await as(db, { role: "user", id: b }, (q) => q("select * from notes"))).toHaveLength(0);
    const mark = "insert into item_completions (user_id, item_id) select $1, id from items limit 1";
    await as(db, { role: "user", id: a }, (q) => q(`${mark} on conflict do nothing`, [a]));
    expect(await as(db, { role: "user", id: b }, (q) => q("select * from item_completions where user_id = $1", [a]))).toHaveLength(0);
    expect(await as(db, { role: "user", id: b }, (q) => q("delete from item_completions where user_id = $1 returning item_id", [a]))).toHaveLength(0);
    await expect(as(db, { role: "user", id: b }, (q) => q(mark, [a]))).rejects.toThrow(/row-level security/);
    await expect(as(db, anon, (q) => q("select * from notes"))).rejects.toThrow(/permission denied/);
  });
  it("a learner who goes straight to the database cannot fill it", async () => {
    const [l] = await service(db, (q) => q<{ id: number }>("select id from lessons limit 1"));
    await expect(as(db, { role: "user", id: a }, (q) => q("insert into notes (user_id, lesson_id, body) values ($1, $2, 'x')", [a, l.id]))).rejects.toThrow(/permission denied/);
    await expect(as(db, { role: "user", id: a }, (q) => q("insert into option_choices (user_id, group_id, option_no) select $1, id, 101 from step_groups limit 1", [a]))).rejects.toThrow(/option_choices_number/);
  });
  it("stored texts and reports are closed to the browser roles", async () => {
    for (const t of ["transcript_segments", "book_pages", "chunks", "reports"])
      await expect(as(db, { role: "user", id: a }, (q) => q(`select * from ${t} limit 1`)), t).rejects.toThrow(/permission denied/);
  });
  it("a learner cannot make themselves an admin", async () => {
    await expect(as(db, { role: "user", id: a }, (q) => q("update profiles set is_admin = true"))).rejects.toThrow(/permission denied/);
  });
  it("deleting an account removes every row it owned", async () => {
    const c = await newUser(db, "c@test");
    const left = await service(db, async (q) => {
      const [l] = await q<{ id: number }>("select id from lessons limit 1");
      await q("select save_lesson_progress($1, $2, 5, '{[0,5)}', false, now())", [c, l.id]);
      await q("insert into enrollments (user_id, science_id) select $1, id from sciences limit 1", [c]);
      await q("insert into item_completions (user_id, item_id) select $1, id from items limit 1", [c]);
      await q("insert into notes (user_id, lesson_id, body) values ($1, $2, 'نص')", [c, l.id]);
      await q("delete from auth.users where id = $1", [c]);
      return n(q(`select (${["lesson_progress", "enrollments", "item_completions", "notes", "profiles"].map((t) => `(select count(*) from ${t} where user_id = $1)`).join(" + ")})::int n`, [c]));
    });
    expect(left).toBe(0);
  });
});

describe("owner tasks", () => {
  it("every statement in SETUP.md runs", async () => {
    const sql = readFileSync("SETUP.md", "utf8").split("## Owner tasks")[1].match(/```sql\n([\s\S]*?)```/)![1];
    const statements = sql.replace(/^--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean);
    expect(statements.length).toBeGreaterThanOrEqual(5);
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
  it("closes the narrowest gaps when there are too many pieces, and leaves the rest as it is", async () => {
    await service(db, async (q) => {
      const few = async (m: string, max: number) => (await q<{ m: string }>("select few_pieces($1::int4multirange, $2)::text m", [m, max]))[0].m;
      const four = "{[0,10),[12,20),[100,110),[111,120)}";
      expect(await few(four, 200)).toBe(four);
      expect(await few(four, 4)).toBe(four);
      expect(await few(four, 3)).toBe("{[0,10),[12,20),[100,120)}");
      expect(await few(four, 2)).toBe("{[0,20),[100,120)}");
      expect(await few(four, 1)).toBe("{[0,120)}");
      expect(await few("{}", 200)).toBe("{}");
    });
  });
  it("keeps a row in at most 200 pieces however it is written, and never loses a second or a page", async () => {
    // what the attack sent: thousands of stretches that never touch
    const broken = (n: number, from = 0) => `{${Array.from({ length: n }, (_, i) => `[${from + 2 * i},${from + 2 * i + 1})`).join(",")}}`;
    type Row = { pieces: number; whole: boolean; bytes: number };
    const row = `(select count(*)::int from unnest(p.w)) pieces, p.w @> $3::int4multirange whole, pg_column_size(p.w) bytes`;
    await service(db, async (q) => {
      const [l] = await q<{ id: number }>("select id from lessons where duration_s is null order by id desc limit 1");
      const lesson = async (m: string) => (await q<Row>(`select ${row} from (select watched w from save_lesson_progress($1, $2, 0, $3, false)) p`, [b, l.id, m]))[0];
      const first = await lesson(broken(5000));
      expect(first).toMatchObject({ pieces: 200, whole: true });
      expect(first.bytes).toBeLessThan(4000);
      // again with other stretches, as two devices would
      expect(await lesson(broken(5000, 20_001))).toMatchObject({ pieces: 200, whole: true });
      // taking back a mark goes around the function
      expect(await q(`update lesson_progress set watched = watched * $3::int4multirange where user_id = $1 and lesson_id = $2
        returning (select count(*)::int from unnest(watched)) pieces`, [b, l.id, broken(5000, 1)])).toEqual([{ pieces: 200 }]);
      // a row that was too long before this rule is put right at its next save
      await q("alter table lesson_progress disable trigger few_pieces");
      await q("update lesson_progress set watched = $3 where user_id = $1 and lesson_id = $2", [b, l.id, broken(5000)]);
      await q("alter table lesson_progress enable trigger few_pieces");
      expect(await lesson("{[0,1)}")).toMatchObject({ pieces: 200, whole: true });

      const [book] = await q<{ id: number }>("update resources set page_count = 20000 where id = (select id from resources where kind = 'book' order by id limit 1) returning id");
      const [pages] = await q<Row>(`select ${row} from (select read_pages w from save_book_progress($1, $2, 1, $3)) p`, [b, book.id, broken(5000, 1)]);
      expect(pages).toMatchObject({ pieces: 200, whole: true });
      await q("update resources set page_count = null where id = $1", [book.id]);
      await q("delete from lesson_progress where user_id = $1", [b]);
      await q("delete from book_progress where user_id = $1", [b]);
    });
  });
});

describe("the removed assistant", () => {
  it("left no table, column or function behind", async () => {
    await service(db, async (q) => {
      expect(await q(`select table_name from information_schema.tables where table_schema = 'public'
        and table_name in ('conversations','messages','daily_usage','trusted_sources','trusted_source_topics','quran_ayat')`)).toEqual([]);
      expect(await q("select column_name from information_schema.columns where table_schema = 'public' and column_name in ('assistant_mode','is_topic','embedding','embedding_model','message_id')")).toEqual([]);
      expect(await q("select proname from pg_proc where proname in ('take_question','return_question','quran_has','search_chunks','guard_explain_only')")).toEqual([]);
      expect(await q("select extname from pg_extension where extname = 'vector'")).toEqual([]);
    });
  });
});

describe("text search", () => {
  it("finds a word whatever its spelling, ignoring unpublished and link-only books", async () => {
    await service(db, async (q) => {
      const [x, y] = await q<{ id: number }>("select id from resources where status = 'published' and madhhab is null and kind = 'book' order by id limit 2");
      await q("update resources set rights = 'public_domain' where id = $1", [x.id]);
      for (const r of [x, y]) await q("insert into chunks (resource_id, seq_from, content, content_hash) values ($1, 1, 'المَدْرَسَةُ التجريبيّة', 'z')", [r.id]);
      expect(await q("select * from search_text('مدرسه')")).toHaveLength(1);
      await q("delete from chunks");
      await q("update resources set rights = 'unknown' where id = $1", [x.id]);
    });
  });
  it("shows a book's text only where the reader would, and a lesson's only where its transcript is shown", async () => {
    await service(db, async (q) => {
      const [book] = await q<{ id: number }>("select id from resources where status = 'published' and madhhab is null and kind = 'book' order by id limit 1");
      const [l] = await q<{ id: number; resource_id: number; rights: string }>(
        "select l.id, l.resource_id, r.rights from lessons l join resources r on r.id = l.resource_id where r.status = 'published' and r.madhhab is null and l.available order by l.id limit 1");
      await q("insert into chunks (resource_id, seq_from, content, content_hash) values ($1, 1, 'نص كتاب تجريبي', 'b')", [book.id]);
      await q("insert into chunks (resource_id, lesson_id, start_s, end_s, content, content_hash) values ($1, $2, 0, 9, 'نص درس تجريبي', 'l')", [l.resource_id, l.id]);
      const found = async () => (await q<{ lesson: boolean }>("select c.lesson_id is not null lesson from search_text('تجريبي') x join chunks c on c.id = x.chunk_id order by 1")).map((x) => (x.lesson ? "lesson" : "book"));
      const rights = (id: number, to: string) => q("update resources set rights = $2::rights_status where id = $1", [id, to]);
      // every video comes with this right: it is played from YouTube, and its transcript is shown beside it
      await rights(l.resource_id, "embed_only");
      // a book that may only be shown in the Internet Archive's own reader keeps its text out of the search
      for (const [to, seen] of [["embed_only", ["lesson"]], ["link_only", ["lesson"]], ["unknown", ["lesson"]], ["permission_granted", ["book", "lesson"]]] as const) {
        await rights(book.id, to);
        expect(await found(), to).toEqual(seen);
      }
      await rights(book.id, "unknown");
      for (const [to, seen] of [["link_only", []], ["unknown", []], ["licensed", ["lesson"]]] as const) {
        await rights(l.resource_id, to);
        expect(await found(), to).toEqual(seen);
      }
      await rights(l.resource_id, l.rights);
      await q("delete from chunks");
    });
  });
  it("keeps the levelled spelling of every name beside it", async () => {
    for (const [t, c] of [["sciences", "title"], ["resources", "title"], ["lessons", "title"], ["people", "name"]])
      expect(await n(service(db, (q) => q(`select count(*)::int n from ${t} where ${c}_norm is distinct from ar_norm(${c})`))), t).toBe(0);
  });
});
