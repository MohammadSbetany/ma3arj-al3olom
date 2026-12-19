-- 0003_app.sql : links, atomic progress, curriculum import, explicit privileges

-- ---------- several links for one resource (volumes) ----------
create table resource_links (
  id bigint generated always as identity primary key,
  resource_id bigint not null references resources(id) on delete cascade,
  sort int not null,
  label text,
  host text not null,
  url text not null,
  unique (resource_id, sort)
);
alter table resource_links enable row level security;
create policy published on resource_links for select using
  (exists (select 1 from resources r where r.id = resource_id));

alter table resources add column if not exists link_note text;
alter table messages add column cost_usd numeric(10,6) not null default 0;
create index on messages(created_at) where role = 'assistant';

-- Stable keys, so a second import updates rows instead of replacing them
create unique index step_groups_key on step_groups(stage_id, sort);
create unique index items_key on items(group_id, option_no, resource_id);
create index on stages(science_id);
create index on step_groups(stage_id);
create index on messages(user_id, created_at);
create index on resource_links(resource_id);
create index on conversations(user_id, created_at);
create index resources_title_trgm on resources using gin (ar_norm(title) gin_trgm_ops);

-- ---------- profiles ----------
create or replace function new_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (user_id, display_name)
  values (new.id, nullif(split_part(coalesce(new.email,''), '@', 1), ''))
  on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function new_profile();

-- ---------- how many entries of a stage are still under review ----------
create or replace function pending_items(p_science bigint)
returns table (stage_id bigint, pending bigint)
language sql stable security definer set search_path = public as $$
  select g.stage_id, count(distinct r.id)
  from items i
  join step_groups g on g.id = i.group_id
  join stages s on s.id = g.stage_id
  join sciences c on c.id = s.science_id
  join resources r on r.id = i.resource_id
  where s.science_id = p_science and c.status = 'published' and madhhab_on(c.madhhab)
    and r.status <> 'published' and madhhab_on(r.madhhab)
  group by g.stage_id
$$;

-- ---------- progress: merged in the database, so two devices never erase each other ----------
create or replace function save_lesson_progress(
  p_user uuid, p_lesson bigint, p_position int, p_ranges int4multirange, p_done boolean, p_at timestamptz default now())
returns lesson_progress language plpgsql as $$
declare lim int; clean int4multirange; row lesson_progress; secs bigint;
begin
  select coalesce(duration_s, 43200) into lim from lessons where id = p_lesson;
  if lim is null then raise exception 'unknown lesson'; end if;
  clean := p_ranges * int4multirange(int4range(0, lim));
  insert into lesson_progress as lp (user_id, lesson_id, position_s, watched, completed_at, updated_at)
  values (p_user, p_lesson, least(greatest(p_position,0), lim), clean, case when p_done then now() end, p_at)
  on conflict (user_id, lesson_id) do update set
    watched = lp.watched + excluded.watched,
    position_s = case when excluded.updated_at >= lp.updated_at then excluded.position_s else lp.position_s end,
    completed_at = coalesce(lp.completed_at, excluded.completed_at),
    updated_at = greatest(lp.updated_at, excluded.updated_at)
  returning * into row;
  if row.completed_at is null and exists (select 1 from lessons where id = p_lesson and duration_s > 0) then
    select coalesce(sum(upper(r) - lower(r)), 0) into secs from unnest(row.watched) r;
    if secs >= 0.9 * lim then
      update lesson_progress set completed_at = now()
      where user_id = p_user and lesson_id = p_lesson returning * into row;
    end if;
  end if;
  return row;
end $$;

create or replace function save_book_progress(
  p_user uuid, p_resource bigint, p_seq int, p_pages int4multirange, p_at timestamptz default now())
returns book_progress language plpgsql as $$
declare lim int; row book_progress;
begin
  select greatest(coalesce(max(seq), 0), coalesce((select page_count from resources where id = p_resource), 0))
    into lim from book_pages where resource_id = p_resource;
  if lim = 0 then raise exception 'book has no pages in the app'; end if;
  insert into book_progress as bp (user_id, resource_id, last_seq, read_pages, updated_at)
  values (p_user, p_resource, least(greatest(p_seq,1), lim), p_pages * int4multirange(int4range(1, lim + 1)), p_at)
  on conflict (user_id, resource_id) do update set
    read_pages = bp.read_pages + excluded.read_pages,
    last_seq = case when excluded.updated_at >= bp.updated_at then excluded.last_seq else bp.last_seq end,
    updated_at = greatest(bp.updated_at, excluded.updated_at)
  returning * into row;
  return row;
end $$;

-- ---------- curriculum import ----------
-- Payload comes from `pipeline seed`. Owner decisions (rights, hidden entries) are never overwritten:
-- an import may publish a draft, but not republish something the owner set to 'reviewed'.
create or replace function import_people(p jsonb) returns void language sql as $$
  insert into people (slug, name)
  select x->>'slug', x->>'name' from jsonb_array_elements(p) x
  on conflict (slug) do update set name = excluded.name where people.name <> excluded.name
$$;

create or replace function import_resource(x jsonb) returns bigint language plpgsql as $$
declare rid bigint; l jsonb; n int;
begin
  insert into resources as r (slug, kind, title, subtitle, author_id, speaker_id, youtube_playlist_id,
      external_url, archive_org_id, madhhab, rights, link_note, status)
  values (x->>'slug', (x->>'kind')::resource_kind, x->>'title', x->>'subtitle',
      (select id from people where slug = x->>'author'), (select id from people where slug = x->>'speaker'),
      x->>'youtube_playlist', x->'links'->0->>'url', x->>'archive_org_id', x->>'madhhab',
      (x->>'rights')::rights_status, x->>'link_note', (x->>'status')::publish_status)
  on conflict (slug) do update set
      kind = excluded.kind, title = excluded.title, subtitle = excluded.subtitle,
      author_id = excluded.author_id, speaker_id = excluded.speaker_id,
      youtube_playlist_id = excluded.youtube_playlist_id, external_url = excluded.external_url,
      archive_org_id = excluded.archive_org_id, madhhab = excluded.madhhab, link_note = excluded.link_note,
      status = case when r.status = 'reviewed' then r.status else excluded.status end
  returning id into rid;

  delete from resource_links where resource_id = rid
    and sort > jsonb_array_length(coalesce(x->'links', '[]'));
  insert into resource_links (resource_id, sort, label, host, url)
  select rid, o, e->>'label', e->>'host', e->>'url'
  from jsonb_array_elements(coalesce(x->'links', '[]')) with ordinality t(e, o)
  on conflict (resource_id, sort) do update
    set label = excluded.label, host = excluded.host, url = excluded.url;

  if jsonb_array_length(coalesce(x->'lessons', '[]')) > 0 then
    -- free the numbers first, then write the current order
    update lessons set number = -number - 1 where resource_id = rid and number >= 0;
    for l, n in select e, o from jsonb_array_elements(x->'lessons') with ordinality t(e, o) loop
      insert into lessons as ls (resource_id, number, youtube_id, title, duration_s, embeddable, available, checked_at)
      values (rid, n, l->>'id', l->>'title', (l->>'duration_s')::int,
              coalesce((l->>'embeddable')::boolean, true), coalesce((l->>'available')::boolean, true),
              (l->>'checked_at')::timestamptz)
      on conflict (resource_id, youtube_id) do update set
        number = excluded.number, title = excluded.title,
        duration_s = coalesce(excluded.duration_s, ls.duration_s),
        embeddable = excluded.embeddable, available = excluded.available, checked_at = excluded.checked_at;
    end loop;
    -- lessons that left the series stay for the learner's history, but are no longer offered
    update lessons set available = false where resource_id = rid and number < 0;
  end if;
  return rid;
end $$;

create or replace function import_science(x jsonb) returns void language plpgsql as $$
declare sid bigint; stid bigint; gid bigint; s jsonb; g jsonb; i jsonb; gi int; ii int;
begin
  insert into sciences as c (slug, parent_id, title, summary, author_note, madhhab, is_topic, assistant_mode,
      source_page_from, source_page_to, sort, status)
  values (x->>'slug', (select id from sciences where slug = x->>'parent'), x->>'title', x->>'summary',
      x->>'author_note', x->>'madhhab', coalesce((x->>'is_topic')::boolean, false),
      (x->>'assistant_mode')::assistant_mode, (x->'source_pages'->>0)::int, (x->'source_pages'->>1)::int,
      (x->>'sort')::int, 'published')
  on conflict (slug) do update set
      parent_id = excluded.parent_id, title = excluded.title, summary = excluded.summary,
      author_note = excluded.author_note, madhhab = excluded.madhhab, is_topic = excluded.is_topic,
      assistant_mode = excluded.assistant_mode, source_page_from = excluded.source_page_from,
      source_page_to = excluded.source_page_to, sort = excluded.sort
  returning id into sid;

  delete from stages where science_id = sid and number > jsonb_array_length(coalesce(x->'stages', '[]'));
  for s in select * from jsonb_array_elements(coalesce(x->'stages', '[]')) loop
    insert into stages (science_id, number, title, goal, author_note, source_page)
    values (sid, (s->>'number')::int, s->>'title', s->>'goal', s->>'author_note', (s->>'source_page')::int)
    on conflict (science_id, number) do update set title = excluded.title, goal = excluded.goal,
      author_note = excluded.author_note, source_page = excluded.source_page
    returning id into stid;
    delete from step_groups where stage_id = stid and sort > jsonb_array_length(s->'groups');
    for g, gi in select e, o from jsonb_array_elements(s->'groups') with ordinality t(e, o) loop
      insert into step_groups (stage_id, sort, title, rule, choose_n, note)
      values (stid, gi, g->>'title', (g->>'rule')::group_rule, (g->>'choose_n')::int, g->>'note')
      on conflict (stage_id, sort) do update set title = excluded.title, rule = excluded.rule,
        choose_n = excluded.choose_n, note = excluded.note
      returning id into gid;
      delete from items where group_id = gid and not exists (
        select 1 from jsonb_array_elements(g->'items') e
        where (e->>'option')::int = items.option_no
          and (select id from resources where slug = e->>'resource') = items.resource_id);
      for i, ii in select e, o from jsonb_array_elements(g->'items') with ordinality t(e, o) loop
        insert into items (group_id, option_no, sort, resource_id, role, note, source_text)
        values (gid, (i->>'option')::int, ii, (select id from resources where slug = i->>'resource'),
                (i->>'role')::item_role, i->>'note', i->>'source_text')
        on conflict (group_id, option_no, resource_id) do update set sort = excluded.sort,
          role = excluded.role, note = excluded.note, source_text = excluded.source_text;
      end loop;
    end loop;
  end loop;
end $$;

create or replace function import_prerequisites(p jsonb) returns void language plpgsql as $$
begin
  insert into prerequisites (stage_id, requires_stage_id, kind, note)
  select a.id, b.id, (x->>'kind')::prereq_kind, x->>'note'
  from jsonb_array_elements(p) x
  join sciences sa on sa.slug = x->>'science' join stages a on a.science_id = sa.id and a.number = (x->>'stage')::int
  join sciences sb on sb.slug = x->>'requires_science' join stages b on b.science_id = sb.id and b.number = (x->>'requires_stage')::int
  on conflict (stage_id, requires_stage_id) do update set kind = excluded.kind, note = excluded.note;
end $$;

-- ---------- privileges ----------
-- Supabase's default grants differ between projects, so state them. Row policies still apply.
revoke all on all tables in schema public from anon, authenticated;
grant usage on schema public to anon, authenticated, service_role;
grant select on madhhabs, people, sciences, stages, prerequisites, resources, resource_links,
  step_groups, lessons, book_sections to anon, authenticated;
-- source_text holds sentences from the source book: for the owner's review, not for the public
grant select (id, group_id, option_no, sort, resource_id, role, range_from, range_to, note)
  on items to anon, authenticated;
grant select, insert, update, delete on enrollments, option_choices, item_completions, notes, conversations
  to authenticated;
grant select on lesson_progress, book_progress, messages, daily_usage, profiles to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

revoke execute on function save_lesson_progress(uuid,bigint,int,int4multirange,boolean,timestamptz),
  save_book_progress(uuid,bigint,int,int4multirange,timestamptz),
  import_people(jsonb), import_resource(jsonb), import_science(jsonb), import_prerequisites(jsonb)
  from public, anon, authenticated;
grant execute on function save_lesson_progress(uuid,bigint,int,int4multirange,boolean,timestamptz),
  save_book_progress(uuid,bigint,int,int4multirange,timestamptz),
  import_people(jsonb), import_resource(jsonb), import_science(jsonb), import_prerequisites(jsonb)
  to service_role;

-- ---------- text search alone: the site search, and the assistant when no embedding is available ----------
create or replace function search_text(q text, p_resource_ids bigint[] default null, p_limit int default 40)
returns table (chunk_id bigint, score double precision)
language plpgsql stable as $$
declare tq tsquery;
begin
  tq := nullif(concat_ws(' | ',
          nullif(replace(plainto_tsquery('simple', ar_norm(q))::text, '&', '|'), ''),
          nullif(replace(plainto_tsquery('arabic', q)::text, '&', '|'), '')), '')::tsquery;
  if tq is null then return; end if;
  return query
  select c.id, ts_rank_cd(c.tsv, tq, 1)::double precision s
  from chunks c join resources r on r.id = c.resource_id
  where c.tsv @@ tq and r.status = 'published' and madhhab_on(r.madhhab)
    and r.rights in ('public_domain','licensed','permission_granted','embed_only')
    and (p_resource_ids is null or r.id = any(p_resource_ids))
  order by s desc, c.id limit p_limit;
end $$;
revoke execute on function search_text(text,bigint[],int) from public, anon, authenticated;
grant execute on function search_text(text,bigint[],int) to service_role;

-- Is this quotation really in the Quran, possibly across consecutive ayat of one sura?
create or replace function quran_has(p text) returns boolean language sql stable as $$
  with n as (select btrim(regexp_replace(ar_norm(p), '[^\u0621-\u064A]+', ' ', 'g')) t)
  select exists (
    select 1 from (select string_agg(content_norm, ' ' order by aya) s from quran_ayat group by sura) x, n
    where length(n.t) > 2 and strpos(' ' || x.s || ' ', ' ' || n.t || ' ') > 0)
$$;
revoke execute on function quran_has(text) from public, anon, authenticated;
grant execute on function quran_has(text) to service_role;

-- A question that ended in a technical error is given back to the learner
create or replace function return_question(p_user uuid) returns void language sql as $$
  update daily_usage set questions = greatest(questions - 1, 0)
  where user_id = p_user and day = (now() at time zone 'Asia/Jerusalem')::date
$$;
revoke execute on function return_question(uuid) from public, anon, authenticated;
grant execute on function return_question(uuid) to service_role;

-- ---------- proposed outside references: all off until a qualified person approves them (guide 10.4) ----------
insert into trusted_sources (name, host, access, verbatim_only) values
  ('المكتبة الشاملة', 'shamela.ws', 'web', false),
  ('إسلام ويب', 'www.islamweb.net', 'web', false),
  ('شبكة الألوكة', 'www.alukah.net', 'web', false),
  ('الإسلام سؤال وجواب', 'islamqa.info', 'web', false),
  ('موقع الشيخ ابن باز', 'binbaz.org.sa', 'web', false),
  ('موقع الشيخ ابن عثيمين', 'binothaimeen.net', 'web', false),
  ('الدرر السنية', 'dorar.net', 'api', true),
  ('فقيه', 'faqieh.com', 'api', false)
on conflict (host) do nothing;
