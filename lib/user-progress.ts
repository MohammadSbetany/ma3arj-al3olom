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

const visibleLesson = `select 1 from lessons where id = $1`;

/** Writes through the database functions that merge, after checking the visitor may see the item. */
export async function saveLesson(user: string, id: number, s: { position: number; watched: [number, number][]; done: boolean; at: number }) {
  const [ok] = await asVisitor(user, (q) => q(visibleLesson, [id]));
  if (!ok) return false;
  await asService((q) => q("select save_lesson_progress($1, $2, $3, $4::int4multirange, $5, $6)",
    [user, id, Math.floor(s.position), format(s.watched), s.done, when(s.at)]));
  return true;
}

/** Takes back "finished". What stays watched can only shrink here; saving a lesson can only add to it. */
export async function undoLesson(user: string, id: number, s: { position: number; watched: [number, number][] }) {
  const rows = await asService((q) => q(
    `update lesson_progress set completed_at = null, watched = watched * $3::int4multirange, position_s = $4, updated_at = now()
     where user_id = $1 and lesson_id = $2 returning lesson_id`, [user, id, format(s.watched), Math.floor(s.position)]));
  return rows.length > 0;
}

export async function saveBook(user: string, id: number, s: { last: number; read: [number, number][]; at: number }) {
  const [ok] = await asVisitor(user, (q) => q("select 1 from resources where id = $1", [id]));
  if (!ok) return false;
  await asService((q) => q("select save_book_progress($1, $2, $3, $4::int4multirange, $5)", [user, id, s.last, format(s.read), when(s.at)]));
  return true;
}

export async function setItem(q: Query, user: string, id: number, done: boolean) {
  if (done)
    await q("insert into item_completions (user_id, item_id) select $1, id from items where id = $2 on conflict do nothing", [user, id]);
  else await q("delete from item_completions where user_id = $1 and item_id = $2", [user, id]);
}

export async function setChoice(q: Query, user: string, group: number, options: number[]) {
  await q("delete from option_choices where user_id = $1 and group_id = $2", [user, group]);
  for (const o of options.slice(0, 20))
    await q(`insert into option_choices (user_id, group_id, option_no) select $1, $2, $3
             where exists (select 1 from items where group_id = $2 and option_no = $3) on conflict do nothing`, [user, group, o]);
}

/** A device clock may be wrong: never store a time in the future. */
const when = (ms: number) => new Date(Math.min(Date.now(), Number.isFinite(ms) && ms > 0 ? ms : Date.now())).toISOString();
