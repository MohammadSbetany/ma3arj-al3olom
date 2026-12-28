import "server-only";
import { cached } from "./cache";
import { asVisitor, type Query } from "./db";
import type { Group, Item, Kind, LessonInfo, Role } from "./progress/rules";

export type LinkInfo = { label: string | null; host: string; url: string };
export type ItemView = Item & {
  slug: string;
  title: string;
  person: string | null;
  note: string | null;
  linkNote: string | null;
  links: LinkInfo[];
  /** text: read in the app; embed: the host's official reader; link: opens the original site; none: a title without a link yet */
  access: "video" | "text" | "pdf" | "embed" | "link" | "none";
  lessonCount: number;
};
export type GroupView = Omit<Group, "items"> & { title: string | null; note: string | null; items: ItemView[] };
export type Prereq = { kind: "required" | "recommended"; note: string | null; science: string; slug: string; stage: string; number: number };
export type StageView = {
  id: number; number: number; title: string; goal: string | null; authorNote: string | null; page: number | null;
  pending: number; prerequisites: Prereq[]; groups: GroupView[];
};
export type ScienceView = {
  id: number; slug: string; title: string; summary: string | null; authorNote: string | null;
  field: { slug: string; title: string; authorNote: string | null } | null; stages: StageView[];
};
export type HomeScience = { id: number; slug: string; title: string; stages: number; refs: number };
export type HomeField = { slug: string; title: string; sciences: HomeScience[]; soon: boolean };
export type HomeRoot = { slug: string; title: string; authorNote: string | null; fields: HomeField[] };

export const HOSTABLE = ["public_domain", "licensed", "permission_granted"];

/** Published content is the same for everyone, so it is read as a guest and shared between visitors (lib/cache.ts). */
export const getHome = (): Promise<HomeRoot[]> =>
  cached("home", () => asVisitor(null, async (q) => {
    const rows = await q<{ id: number; slug: string; title: string; parent_id: number | null; author_note: string | null; stages: number; refs: number }>(`
      select s.id, s.slug, s.title, s.parent_id, case when s.parent_id is null then s.author_note end author_note,
        -- side chapters («التوسع: …») are listed beside the stages, not counted among them
        (select coalesce(nullif(count(*) filter (where t.title like 'المرحلة%'), 0), count(*))::int from stages t where t.science_id = s.id) stages,
        (select count(distinct i.resource_id)::int from stages t join step_groups g on g.stage_id = t.id
           join items i on i.group_id = g.id where t.science_id = s.id) refs
      from sciences s order by s.sort`);
    const kids = (id: number | null) => rows.filter((r) => r.parent_id === id);
    return kids(null).map((root) => ({
      slug: root.slug, title: root.title, authorNote: root.author_note,
      fields: kids(root.id).map((f) => {
        const sciences = kids(f.id).map(({ id, slug, title, stages, refs }) => ({ id, slug, title, stages, refs }));
        return { slug: f.slug, title: f.title, sciences, soon: !sciences.some((s) => s.refs > 0) };
      }),
    }));
  }));

type ItemRow = {
  id: number; group_id: number; stage_id: number; option_no: number; role: Role; range_from: number | null; range_to: number | null;
  note: string | null; resource_id: number; slug: string; kind: Kind; title: string; person: string | null; link_note: string | null;
  rights: string; text_from: string; page_count: number | null; has_pdf: boolean; archive_org_id: string | null;
};

export const getScience = (slug: string): Promise<ScienceView | null> =>
  cached(`science:${slug}`, async () => {
    const [s] = await asVisitor(null, (q) => q<{ id: number; slug: string; title: string; summary: string | null; author_note: string | null; fslug: string | null; ftitle: string | null; fnote: string | null }>(
      `select s.id, s.slug, s.title, s.summary, s.author_note, f.slug fslug, f.title ftitle, f.author_note fnote
       from sciences s left join sciences f on f.id = s.parent_id where s.slug = $1`, [slug]));
    if (!s) return null;
    return {
      id: s.id, slug: s.slug, title: s.title, summary: s.summary, authorNote: s.author_note,
      field: s.fslug && s.ftitle ? { slug: s.fslug, title: s.ftitle, authorNote: s.fnote } : null, stages: await getStages(s.id),
    };
  });

export const getStages = (scienceId: number) => cached(`stages:${scienceId}`, () => asVisitor(null, (q) => loadStages(q, scienceId)));

async function loadStages(q: Query, scienceId: number): Promise<StageView[]> {
  const stages = await q<{ id: number; number: number; title: string; goal: string | null; author_note: string | null; source_page: number | null }>(
    "select id, number, title, goal, author_note, source_page from stages where science_id = $1 order by number", [scienceId]);
  if (!stages.length) return [];
  const pending = await q<{ stage_id: number; pending: number }>("select stage_id, pending::int from pending_items($1)", [scienceId]);
  const pre = await q<{ stage_id: number; kind: "required" | "recommended"; note: string | null; science: string; slug: string; stage: string; number: number }>(
    `select p.stage_id, p.kind, p.note, c.title science, c.slug, t.title stage, t.number from prerequisites p
     join stages t on t.id = p.requires_stage_id join sciences c on c.id = t.science_id
     where p.stage_id in (select id from stages where science_id = $1)`, [scienceId]);
  const groups = await q<{ id: number; stage_id: number; title: string | null; rule: "all" | "choose"; choose_n: number | null; note: string | null }>(
    `select g.id, g.stage_id, g.title, g.rule, g.choose_n, g.note from step_groups g join stages s on s.id = g.stage_id
     where s.science_id = $1 order by g.sort`, [scienceId]);
  const items = await q<ItemRow>(
    `select i.id, i.group_id, g.stage_id, i.option_no, i.role, i.range_from, i.range_to, i.note, r.id resource_id, r.slug, r.kind,
       r.title, coalesce(a.name, p.name) person, r.link_note, r.rights, r.text_from, r.page_count, r.pdf_path is not null has_pdf, r.archive_org_id
     from items i join step_groups g on g.id = i.group_id join stages s on s.id = g.stage_id join resources r on r.id = i.resource_id
     left join people a on a.id = r.author_id left join people p on p.id = r.speaker_id
     where s.science_id = $1 order by i.option_no, i.sort`, [scienceId]);
  const ids = [...new Set(items.map((i) => i.resource_id))];
  const lessons = await lessonsOf(q, ids);
  const links = await q<{ resource_id: number } & LinkInfo>(
    "select resource_id, label, host, url from resource_links where resource_id = any($1::bigint[]) order by sort", [ids]);
  const linksBy = groupBy(links, (l) => l.resource_id);
  const view = (i: ItemRow): ItemView => {
    const ls = lessons.get(i.resource_id) ?? [];
    const access = accessOf(i, ls.length > 0, linksBy.has(i.resource_id));
    return {
      id: i.id, option: i.option_no, role: i.role, kind: i.kind, resourceId: i.resource_id, rangeFrom: i.range_from, rangeTo: i.range_to,
      pages: access === "text" || access === "pdf" ? i.page_count : null, lessons: ls, slug: i.slug, title: i.title, person: i.person,
      note: i.note, linkNote: i.link_note, access, lessonCount: ls.filter((l) => l.available).length,
      links: (linksBy.get(i.resource_id) ?? []).map(({ label, host, url }) => ({ label, host, url })),
    };
  };
  return stages.map((s) => ({
    id: s.id, number: s.number, title: s.title, goal: s.goal, authorNote: s.author_note, page: s.source_page,
    pending: pending.find((p) => p.stage_id === s.id)?.pending ?? 0,
    prerequisites: pre.filter((p) => p.stage_id === s.id).map(({ kind, note, science, slug, stage, number }) => ({ kind, note, science, slug, stage, number })),
    groups: groups.filter((g) => g.stage_id === s.id)
      .map((g) => ({ id: g.id, title: g.title, rule: g.rule, chooseN: g.choose_n, note: g.note, items: items.filter((i) => i.group_id === g.id).map(view) }))
      .filter((g) => g.items.length > 0),
  }));
}

export function accessOf(r: { kind: Kind; rights: string; text_from: string; has_pdf: boolean; archive_org_id: string | null }, hasLessons: boolean, hasLinks: boolean): ItemView["access"] {
  const outside = hasLinks ? "link" : "none";
  if (r.kind === "video" || r.kind === "video_series") return hasLessons ? "video" : outside;
  if (HOSTABLE.includes(r.rights) && r.text_from !== "none") return "text";
  if (HOSTABLE.includes(r.rights) && r.has_pdf) return "pdf";
  if (r.rights === "embed_only" && r.archive_org_id) return "embed";
  return outside;
}

async function lessonsOf(q: Query, ids: number[]): Promise<Map<number, LessonInfo[]>> {
  const rows = await q<{ id: number; resource_id: number; duration_s: number | null; available: boolean }>(
    "select id, resource_id, duration_s, available from lessons where resource_id = any($1::bigint[]) and number >= 0 order by resource_id, number", [ids]);
  return new Map([...groupBy(rows, (r) => r.resource_id)].map(([k, v]) =>
    [k, v.map((l) => ({ id: l.id, durationS: l.duration_s, available: l.available }))]));
}

function groupBy<T, K>(xs: T[], key: (x: T) => K): Map<K, T[]> {
  const out = new Map<K, T[]>();
  for (const x of xs) {
    const k = key(x);
    const l = out.get(k);
    if (l) l.push(x);
    else out.set(k, [x]);
  }
  return out;
}

/* ---------- one lesson, one book ---------- */

export type Context = { scienceId: number; scienceSlug: string; scienceTitle: string; stage: number; stageTitle: string };

/** Every place of a resource in the roadmap. */
const contextsOf = (q: Query, resourceId: number) => q<Context>(
  `select distinct on (c.id, t.number) c.id "scienceId", c.slug "scienceSlug", c.title "scienceTitle", t.number stage, t.title "stageTitle"
   from items i join step_groups g on g.id = i.group_id join stages t on t.id = g.stage_id join sciences c on c.id = t.science_id
   where i.resource_id = $1 order by c.id, t.number`, [resourceId]);

export type LessonRow = { id: number; number: number; youtubeId: string; title: string; durationS: number | null; available: boolean; embeddable: boolean };
export type LessonPage = {
  lesson: LessonRow; resource: { id: number; slug: string; title: string; kind: Kind; person: string | null; linkNote: string | null };
  /** whether there is a transcript that may be shown */
  transcript: boolean; lessons: LessonRow[]; context: Context | null;
};

const LESSON_COLS = `id, number, youtube_id "youtubeId", title, duration_s "durationS", available, embeddable`;

export const getLesson = (id: number): Promise<LessonPage | null> =>
  cached(`lesson:${id}`, () => asVisitor(null, async (q) => {
    const [l] = await q<LessonRow & { resource_id: number; text_from: string }>(`select ${LESSON_COLS}, resource_id, text_from from lessons where id = $1`, [id]);
    if (!l) return null;
    const { resource_id, text_from, ...lesson } = l;
    const [{ rights, ...resource }] = await q<LessonPage["resource"] & { rights: string }>(
      `select r.id, r.slug, r.title, r.kind, coalesce(p.name, a.name) person, r.link_note "linkNote", r.rights from resources r
       left join people p on p.id = r.speaker_id left join people a on a.id = r.author_id where r.id = $1`, [resource_id]);
    const lessons = await q<LessonRow>(`select ${LESSON_COLS} from lessons where resource_id = $1 and number >= 0 order by number`, [resource_id]);
    const [context = null] = await contextsOf(q, resource_id);
    return { lesson, resource, lessons, context, transcript: text_from !== "none" && [...HOSTABLE, "embed_only"].includes(rights) };
  }));

export type BookPage = {
  id: number; slug: string; title: string; person: string | null; kind: Kind; edition: string | null; publisher: string | null; linkNote: string | null;
  pages: number | null; archiveId: string | null; access: ItemView["access"]; links: LinkInfo[]; context: Context | null; itemId: number | null;
  sections: { id: number; parentId: number | null; title: string; seq: number }[];
};

/** `item` is the place in the roadmap the book was opened from. */
export async function getBook(slug: string, item: number | null = null): Promise<BookPage | null> {
  const b = await cached(`book:${slug}`, () => loadBook(slug));
  if (!b) return null;
  const at = b.places.find((p) => p.id === item) ?? b.places[0];
  return { ...b.book, itemId: at?.id ?? null, context: b.contexts.find((c) => c.scienceId === at?.science && c.stage === at.stage) ?? null };
}

const loadBook = (slug: string) => asVisitor(null, async (q) => {
  const [r] = await q<ItemRow & { edition: string | null; publisher: string | null }>(
    `select r.id, r.slug, r.title, r.kind, coalesce(a.name, p.name) person, r.edition, r.publisher, r.link_note, r.page_count, r.rights,
       r.text_from, r.pdf_path is not null has_pdf, r.archive_org_id
     from resources r left join people a on a.id = r.author_id left join people p on p.id = r.speaker_id where r.slug = $1`, [slug]);
  if (!r) return null;
  // a series with lessons has its own pages; one that only has outside links (sound files, a page) is shown here
  if ((r.kind === "video" || r.kind === "video_series")
    && (await q("select 1 from lessons where resource_id = $1 and number >= 0 limit 1", [r.id])).length) return null;
  const links = await q<LinkInfo>("select label, host, url from resource_links where resource_id = $1 order by sort", [r.id]);
  const sections = await q<BookPage["sections"][number]>(
    `select id, parent_id "parentId", title, seq from book_sections where resource_id = $1 order by sort`, [r.id]);
  const places = await q<{ id: number; science: number; stage: number }>(
    `select i.id, t.science_id science, t.number stage from items i join step_groups g on g.id = i.group_id join stages t on t.id = g.stage_id
     where i.resource_id = $1 order by i.id`, [r.id]);
  return {
    places, contexts: await contextsOf(q, r.id),
    book: {
      id: r.id, slug: r.slug, title: r.title, person: r.person, kind: r.kind, edition: r.edition, publisher: r.publisher, linkNote: r.link_note,
      pages: r.page_count, archiveId: r.archive_org_id, access: accessOf(r, false, links.length > 0), links, sections,
    },
  };
});
