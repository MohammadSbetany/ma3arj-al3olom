import "server-only";
import { cached } from "./cache";
import { asService, asVisitor } from "./db";
import { clean } from "./http";
import { clock, digits, fmt, m } from "./i18n";

export type Hit = { href: string; title: string; sub: string };
export type Results = { sciences: Hit[]; books: Hit[]; lessons: Hit[]; texts: (Hit & { snippet: string })[] };
type Passage = {
  slug: string; title: string; lessonId: number | null; startS: number | null; seq: number | null; pageLabel: string | null;
  volume: string | null; heading: string | null; snippet: string;
};

const placeOf = (p: Passage) =>
  p.lessonId && p.startS !== null ? `${p.heading ?? ""} ${clock(p.startS)}`.trim()
    : [p.heading, p.volume && fmt(m.book.volume, { n: digits(p.volume) }), p.pageLabel && fmt(m.book.page, { n: digits(p.pageLabel) })].filter(Boolean).join("، ");
const hrefOf = (p: Passage) => (p.lessonId ? `/learn/lesson/${p.lessonId}?t=${Math.floor(p.startS ?? 0)}` : `/learn/book/${p.slug}?p=${p.seq ?? 1}`);

export function searchAll(text: string): Promise<Results> {
  const t = clean(text).trim().slice(0, 100);
  return cached(`search:${t}`, () => find(t), "searches");
}

async function find(t: string): Promise<Results> {
  // every word must appear, in any order, with or without «ال»; ar_norm() has already levelled the spelling of the stored names
  const all = (col: string) => `(select bool_and(strpos(${col}, regexp_replace(w, '^و?ال(?=...)', '')) > 0) from regexp_split_to_table(ar_norm($1), '\\s+') w where w <> '')`;
  const names = await asVisitor(null, async (q) => ({
    sciences: await q<Hit>(`select '/science/' || s.slug href, s.title, coalesce(p.title, '') sub from sciences s left join sciences p on p.id = s.parent_id
      where s.parent_id is not null and exists (select 1 from stages where science_id = s.id) and ${all("s.title_norm")} order by length(s.title) limit 8`, [t]),
    resources: await q<Hit & { kind: string }>(`select r.kind, case when r.kind in ('video_series','video') then '/learn/series/' else '/learn/book/' end || r.slug href, r.title, coalesce(a.name, s.name, '') sub
      from resources r left join people a on a.id = r.author_id left join people s on s.id = r.speaker_id
      where exists (select 1 from items where resource_id = r.id) and ${all("(r.title_norm || ' ' || coalesce(a.name_norm, s.name_norm, ''))")}
      order by strpos(r.title_norm, ar_norm($1)) = 0, length(r.title) limit 60`, [t]),
    lessons: await q<Hit>(`select '/learn/lesson/' || l.id href, l.title, r.title sub from lessons l join resources r on r.id = l.resource_id
      where l.available and l.number >= 0 and ${all("l.title_norm")} order by r.title, l.number limit 30`, [t]),
  }));
  const texts = t.length < 3 ? [] : await asService((q) => q<Passage>(
    `select r.slug, r.title, c.lesson_id "lessonId", c.start_s "startS", c.seq_from seq, c.page_label "pageLabel", c.volume,
       c.heading_path heading, left(c.content, 220) snippet
     from search_text($1, null, 20) x join chunks c on c.id = x.chunk_id join resources r on r.id = c.resource_id order by x.score desc`, [t]));
  const video = (k: string) => k === "video" || k === "video_series";
  return {
    sciences: names.sciences, books: names.resources.filter((r) => !video(r.kind)),
    lessons: [...names.resources.filter((r) => video(r.kind)), ...names.lessons],
    texts: texts.map((p) => ({ href: hrefOf(p), title: p.title, sub: placeOf(p), snippet: p.snippet })),
  };
}
