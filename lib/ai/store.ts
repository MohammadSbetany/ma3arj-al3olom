import "server-only";
import { contextsOf, loadStages, type Context } from "../catalog";
import { asService, asVisitor, type Query } from "../db";
import { nextItem } from "../progress/rules";
import { itemHref } from "../hrefs";
import { loadProgress } from "../user-progress";
import { embedQuery } from "./embed";
import type { Store } from "./flow";
import type { Passage, StudentContext } from "./types";
import { clock, digits, fmt, m } from "../i18n";

const COLS = `c.id, c.resource_id "resourceId", r.slug "resourceSlug", r.title "resourceTitle", coalesce(a.name, s.name) person, c.lesson_id "lessonId",
  c.start_s "startS", c.seq_from seq, c.page_label "pageLabel", c.volume, c.heading_path heading, c.content, (c.lesson_id is not null) auto`;
const FROM = `chunks c join resources r on r.id = c.resource_id left join people a on a.id = r.author_id left join people s on s.id = r.speaker_id`;
const USABLE = `r.status = 'published' and madhhab_on(r.madhhab) and r.rights in ('public_domain','licensed','permission_granted','embed_only')`;

export type Place = { kind: "lesson" | "book" | "science"; resourceId: number | null; lessonId: number | null; title: string; position: number };
export type Resolved = { place: Place; context: Context; student: StudentContext; hosts: string[] };

/**
 * Topic and mode come from the lesson or book itself, read with the visitor's own permissions.
 * The browser only says what is open and where; it never says which rules apply.
 */
export async function resolvePlace(user: string, p: { kind: "lesson" | "book" | "science"; id: number; position: number }): Promise<Resolved | null> {
  const base = await asVisitor(user, async (q) => {
    if (p.kind === "science") {
      const [c] = await q<Context>(
        `with recursive up as (select id, parent_id, is_topic, title from sciences where id = $1
           union all select x.id, x.parent_id, x.is_topic, x.title from up join sciences x on x.id = up.parent_id where not up.is_topic)
         select s.id "scienceId", s.slug "scienceSlug", s.title "scienceTitle", 1 stage, '' "stageTitle", up.id "topicId", up.title "topicTitle", s.assistant_mode mode
         from sciences s, up where s.id = $1 and up.is_topic`, [p.id]);
      // in fiqh the helper opens only inside a book or a lesson
      return c && c.mode === "topic" ? { contexts: [c], title: c.scienceTitle, resourceId: null } : null;
    }
    const [r] = await q<{ id: number; title: string }>(p.kind === "lesson"
      ? "select r.id, l.title from lessons l join resources r on r.id = l.resource_id where l.id = $1"
      : "select id, title from resources where id = $1", [p.id]);
    return r ? { contexts: await contextsOf(q, r.id), title: r.title, resourceId: r.id } : null;
  });
  if (!base?.contexts.length) return null;
  // also look at hidden places: one place under الفقه is enough for the strict mode
  const all = base.resourceId ? await asService((q) => contextsOf(q, base.resourceId!)) : base.contexts;
  const fiqh = all.some((c) => c.mode === "explain_only");
  const context: Context = { ...(base.contexts.find((c) => c.mode === "explain_only") ?? base.contexts[0]), mode: fiqh ? "explain_only" : "topic" };
  const place: Place = { kind: p.kind, resourceId: base.resourceId, lessonId: p.kind === "lesson" ? p.id : null, title: base.title, position: Math.max(0, Math.floor(p.position)) };
  const { nearby, hosts, at } = await asService(async (q) => ({
    nearby: (await openPassages(q, place)).map((x) => x.content).join("\n"),
    hosts: fiqh ? [] : (await q<{ host: string }>(
      `select t.host from trusted_sources t join trusted_source_topics x on x.source_id = t.id
       where x.science_id = $1 and t.enabled and t.access = 'web' and not t.verbatim_only order by t.host`, [context.topicId])).map((h) => h.host),
    at: place.kind === "lesson" ? clock(place.position) : place.kind === "book" ? fmt(m.book.page, { n: digits(String(place.position)) }) : null,
  }));
  return {
    place, context, hosts,
    student: { topic: context.topicTitle, science: context.scienceTitle, stage: context.stageTitle, stageNumber: context.stage, place: place.title, placeKind: place.kind, at, nearby },
  };
}

async function openPassages(q: Query, p: Place): Promise<Passage[]> {
  if (p.kind === "lesson")
    return q<Passage>(`select ${COLS} from ${FROM} where c.lesson_id = $1 and c.end_s >= $2::int - 60 and c.start_s <= $2::int + 60 and ${USABLE} order by c.start_s limit 4`, [p.lessonId, p.position]);
  if (p.kind === "book")
    return q<Passage>(`select ${COLS} from ${FROM} where c.resource_id = $1 and c.seq_from <= $2 and c.seq_to >= $2 and ${USABLE} order by c.id limit 6`, [p.resourceId, p.position || 1]);
  return [];
}

export function makeStore(user: string, r: Resolved): Store {
  const { place, context } = r;
  return {
    openPassages: () => asService((q) => openPassages(q, place)),

    async search(phrasings) {
      const scope = await asVisitor(user, (q) => q<{ id: number }>(context.mode === "explain_only"
        // the open resource and whatever is bundled with it in the same option of the same step
        ? `select $1::bigint id union select b.resource_id from items a join items b on b.group_id = a.group_id and b.option_no = a.option_no where a.resource_id = $1`
        : `with recursive t as (select id from sciences where id = $1 union all select s.id from sciences s join t on s.parent_id = t.id)
           select distinct i.resource_id id from items i join step_groups g on g.id = i.group_id join stages s on s.id = g.stage_id where s.science_id in (select id from t)`,
        [context.mode === "explain_only" ? place.resourceId : context.topicId]));
      const ids = scope.map((x) => x.id);
      const texts = [...new Set(phrasings.map((p) => p.trim()).filter(Boolean))].slice(0, 4);
      const vectors = await Promise.all(texts.map(embedQuery));
      return asService(async (q) => {
        const score = new Map<number, number>();
        for (const [n, text] of texts.entries()) {
          const rows = await q<{ chunk_id: number; score: number }>(vectors[n]
            ? "select * from search_chunks($1, $2::halfvec, $3::bigint[], null, 40)" : "select * from search_text($1, $2::bigint[], 40)",
            vectors[n] ? [text, vectors[n], ids] : [text, ids]);
          // rank fusion again across phrasings
          rows.forEach((x, rank) => score.set(x.chunk_id, (score.get(x.chunk_id) ?? 0) + 1 / (60 + rank)));
        }
        const top = [...score].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([id]) => id);
        const ps = await q<Passage>(`select ${COLS} from ${FROM} where c.id = any($1::bigint[]) and ${USABLE}`, [top]);
        return ps.sort((a, b) => top.indexOf(a.id) - top.indexOf(b.id));
      });
    },

    async nextStep() {
      const progress = await loadProgress(user, context.scienceId);
      const stages = await asVisitor(user, (q) => loadStages(q, context.scienceId));
      const n = nextItem(stages, progress);
      const item = n && stages.flatMap((s) => s.groups.flatMap((g) => g.items)).find((x) => x.id === n.item.id);
      return { science: context.scienceTitle, item: item ? item.title : null, href: item ? itemHref(item, progress) : null };
    },

    isQuran: (t) => asService(async (q) => (await q<{ ok: boolean }>("select quran_has($1) ok", [t]))[0].ok),
    contains: (hay, needle) => asService(async (q) => (await q<{ ok: boolean }>("select strpos(ar_norm($1), ar_norm($2)) > 0 ok", [hay, needle.trim()]))[0].ok),
    sciences: () => asVisitor(user, (q) => q("select slug, title from sciences where parent_id is not null order by sort")),
  };
}
