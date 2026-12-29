import "server-only";
import { asService, asVisitor, type Query } from "./db";
import { format, parse } from "./progress/ranges";
import { emptyProgress, type Progress } from "./progress/rules";

/** The learner's saved progress, for one science or for everything. */
export async function loadProgress(user: string | null, scienceId?: number): Promise<Progress> {
  const p = emptyProgress();
  if (!user) return p;
  const scope = scienceId
    ? `in (select i.resource_id from items i join step_groups g on g.id = i.group_id join stages s on s.id = g.stage_id where s.science_id = $1)`
    : `is not null and $1::bigint is null`;
  await asVisitor(user, async (q) => {
    const arg = [scienceId ?? null];
    for (const r of await q<{ lesson_id: number; position_s: number; watched: string; done: boolean; at: number }>(
      `select lp.lesson_id, lp.position_s, lp.watched::text watched, lp.completed_at is not null done, extract(epoch from lp.updated_at)::float8 * 1000 "at"
       from lesson_progress lp join lessons l on l.id = lp.lesson_id where l.resource_id ${scope}`, arg))
      p.lessons[r.lesson_id] = { position: r.position_s, watched: parse(r.watched), done: r.done, at: Number(r.at) };
    for (const r of await q<{ resource_id: number; last_seq: number; read_pages: string; at: number }>(
      `select resource_id, last_seq, read_pages::text read_pages, extract(epoch from updated_at)::float8 * 1000 "at" from book_progress where resource_id ${scope}`, arg))
      p.books[r.resource_id] = { last: r.last_seq, read: parse(r.read_pages), at: Number(r.at) };
    for (const r of await q<{ item_id: number }>("select item_id from item_completions")) p.items[r.item_id] = true;
    for (const r of await q<{ group_id: number; option_no: number }>("select group_id, option_no from option_choices order by option_no"))
      (p.choices[r.group_id] ??= []).push(r.option_no);
  });
  return p;
}

type Ranges = [number, number][];
export type Entry =
  | { type: "lesson"; id: number; position: number; watched: Ranges; done: boolean; at: number }
  | { type: "undo"; id: number; position: number; watched: Ranges; at: number }
  | { type: "book"; id: number; last: number; read: Ranges; at: number }
  | { type: "item"; id: number; done: boolean }
  | { type: "choice"; id: number; options: number[] }
  | { type: "enroll"; id: number };

/**
 * Saves a list in two transactions, however long it is: first as the learner, whose own permissions decide what exists,
 * then through the database functions that merge. Returns how many entries were accepted.
 */
export async function saveEntries(user: string, entries: Entry[]): Promise<number> {
  const ids = (type: Entry["type"]) => entries.filter((e) => e.type === type).map((e) => e.id);
  let saved = 0;
  const seen = await asVisitor(user, async (q) => {
    const visible = async (sql: string, xs: number[]) => new Set(xs.length ? (await q<{ id: number }>(sql, [xs])).map((r) => r.id) : []);
    const lessons = await visible("select id from lessons where id = any($1::bigint[])", ids("lesson"));
    const books = await visible("select id from resources where id = any($1::bigint[]) and page_count > 0", ids("book"));
    for (const e of entries) {
      if (e.type === "item") await setItem(q, user, e.id, e.done);
      else if (e.type === "choice") await setChoice(q, user, e.id, e.options);
      else if (e.type === "enroll")
        await q(`insert into enrollments (user_id, science_id) select $1, id from sciences where id = $2
                 on conflict (user_id, science_id) do update set last_opened_at = now()`, [user, e.id]);
      else continue;
      saved++;
    }
    return { lessons, books };
  });
  const rest = entries.filter((e) => (e.type === "lesson" && seen.lessons.has(e.id)) || (e.type === "book" && seen.books.has(e.id)) || e.type === "undo");
  if (rest.length)
    await asService(async (q) => {
      for (const e of rest) {
        if (e.type === "lesson")
          await q("select save_lesson_progress($1, $2, $3, $4::int4multirange, $5, $6)", [user, e.id, Math.floor(e.position), format(e.watched), e.done, when(e.at)]);
        else if (e.type === "book") await q("select save_book_progress($1, $2, $3, $4::int4multirange, $5)", [user, e.id, e.last, format(e.read), when(e.at)]);
        // takes back "finished": what stays watched can only shrink here, and saving a lesson can only add to it
        else if (e.type === "undo") {
          const rows = await q(`update lesson_progress set completed_at = null, watched = watched * $3::int4multirange, position_s = $4, updated_at = now()
            where user_id = $1 and lesson_id = $2 returning lesson_id`, [user, e.id, format(e.watched), Math.floor(e.position)]);
          if (!rows.length) continue;
        }
        saved++;
      }
    });
  return saved;
}

async function setItem(q: Query, user: string, id: number, done: boolean) {
  if (done)
    await q("insert into item_completions (user_id, item_id) select $1, id from items where id = $2 on conflict do nothing", [user, id]);
  else await q("delete from item_completions where user_id = $1 and item_id = $2", [user, id]);
}

async function setChoice(q: Query, user: string, group: number, options: number[]) {
  await q("delete from option_choices where user_id = $1 and group_id = $2", [user, group]);
  // every option in one statement, so that a long list is not a long row of queries
  if (options.length)
    await q(`insert into option_choices (user_id, group_id, option_no) select $1::uuid, $2::bigint, o from unnest($3::int[]) o
             where exists (select 1 from items where group_id = $2 and option_no = o) on conflict do nothing`, [user, group, options.slice(0, 20)]);
}

/** A device clock may be wrong: never store a time in the future. */
const when = (ms: number) => new Date(Math.min(Date.now(), Number.isFinite(ms) && ms > 0 ? ms : Date.now())).toISOString();
