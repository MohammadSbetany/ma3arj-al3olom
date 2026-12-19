-- 0001_init.sql : Ma3arj Al-3olom
create extension if not exists vector;      -- pgvector >= 0.8
create extension if not exists pg_trgm;

-- ---------- enums ----------
create type item_role      as enum ('core','parallel','memorize','optional','reference');
create type group_rule     as enum ('all','choose');
create type resource_kind  as enum ('video_series','video','book');
create type rights_status  as enum ('public_domain','licensed','permission_granted','embed_only','link_only','unknown');
create type publish_status as enum ('draft','reviewed','published');
create type text_source    as enum ('none','faqieh','shamela','waqfeya','ocr','asr','manual');
create type prereq_kind    as enum ('required','recommended');
create type assistant_mode as enum ('topic','explain_only');
create type answer_outcome as enum ('answered','partial','no_reliable_source','fatwa_declined','off_topic','error');

-- ---------- Arabic normalisation: the ONLY place it is defined ----------
create or replace function ar_norm(t text) returns text
language sql immutable parallel safe as $$
  select lower(translate(
    regexp_replace(coalesce(t,''), '[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]', '', 'g'),
    'أإآٱىةؤئ', 'اااايهوي'))
$$;

-- ---------- schools of law: hidden until switched on ----------
create table madhhabs (
  slug text primary key,
  name text not null,
  enabled boolean not null default false
);
insert into madhhabs (slug, name) values
  ('hanafi','حنفي'), ('maliki','مالكي'), ('shafii','شافعي'), ('hanbali','حنبلي');

-- true for content that follows no school, or an enabled one
create or replace function madhhab_on(m text) returns boolean
language sql stable security definer set search_path = public as $$
  select m is null or exists (select 1 from madhhabs where slug = m and enabled)
$$;

-- ---------- curriculum ----------
create table people (
  id bigint generated always as identity primary key,
  slug text unique not null,
  name text not null,
  death_hijri int,
  bio text
);

create table sciences (
  id bigint generated always as identity primary key,
  slug text unique not null,
  parent_id bigint references sciences(id) on delete restrict,
  title text not null,
  summary text,
  author_note text,                 -- guidance of the roadmap's author, verbatim
  madhhab text references madhhabs(slug),     -- null when not school-specific
  is_topic boolean not null default false,    -- level at which the assistant limits questions
  assistant_mode assistant_mode not null default 'topic',  -- fiqh: 'explain_only'
  source_page_from int, source_page_to int,   -- printed pages in the source book
  sort int not null default 0,
  status publish_status not null default 'draft'
);

create table stages (
  id bigint generated always as identity primary key,
  science_id bigint not null references sciences(id) on delete cascade,
  number int not null,
  title text not null,
  goal text,
  author_note text,
  source_page int,
  unique (science_id, number)
);

create table prerequisites (
  stage_id bigint not null references stages(id) on delete cascade,
  requires_stage_id bigint not null references stages(id) on delete cascade,
  kind prereq_kind not null default 'required',
  note text,
  primary key (stage_id, requires_stage_id),
  check (stage_id <> requires_stage_id)
);

create table resources (
  id bigint generated always as identity primary key,
  slug text unique not null,
  kind resource_kind not null,
  title text not null,
  subtitle text,
  author_id  bigint references people(id),   -- author of the text
  speaker_id bigint references people(id),   -- sheikh explaining it
  editor text, publisher text, edition text,
  youtube_playlist_id text,
  youtube_channel_title text,
  external_url text,
  pdf_path text,                             -- private storage key, never a public URL
  archive_org_id text,
  page_count int,
  madhhab text references madhhabs(slug),     -- null when not school-specific
  rights rights_status not null default 'unknown',
  rights_note text,
  text_from text_source not null default 'none',
  text_source_ref text,                      -- Faqieh playlist id, Shamela book id...
  status publish_status not null default 'draft'
);

-- A stage is a list of groups. 'all' = do every option; 'choose' = do choose_n options.
create table step_groups (
  id bigint generated always as identity primary key,
  stage_id bigint not null references stages(id) on delete cascade,
  sort int not null default 0,
  title text,
  rule group_rule not null default 'all',
  choose_n int,
  note text,
  check ((rule = 'all' and choose_n is null) or (rule = 'choose' and choose_n >= 1))
);

-- Items sharing (group_id, option_no) form one bundle, e.g. "book A + its lectures".
create table items (
  id bigint generated always as identity primary key,
  group_id bigint not null references step_groups(id) on delete cascade,
  option_no int not null default 1,
  sort int not null default 0,
  resource_id bigint not null references resources(id) on delete restrict,
  role item_role not null default 'core',
  range_from int, range_to int,              -- lessons (series) or page seq (book); null = all
  note text,
  source_text text                           -- original sentence from the source file
);
create index on items(group_id);
create index on items(resource_id);

create table lessons (
  id bigint generated always as identity primary key,
  resource_id bigint not null references resources(id) on delete cascade,
  number int not null,
  youtube_id text not null,
  title text not null,
  duration_s int,
  embeddable boolean not null default true,
  available boolean not null default true,
  checked_at timestamptz,
  faqieh_media_id bigint,
  text_from text_source not null default 'none',
  unique (resource_id, number),
  unique (resource_id, youtube_id)
);

-- ---------- text ----------
create table transcript_segments (
  lesson_id bigint not null references lessons(id) on delete cascade,
  idx int not null,
  start_s real not null,
  end_s real not null,
  content text not null,
  corrected boolean not null default false,
  primary key (lesson_id, idx)
);

create table book_sections (
  id bigint generated always as identity primary key,
  resource_id bigint not null references resources(id) on delete cascade,
  parent_id bigint references book_sections(id) on delete cascade,
  title text not null,
  seq int not null,
  sort int not null
);

create table book_pages (
  resource_id bigint not null references resources(id) on delete cascade,
  seq int not null,                          -- 1..n reading order
  volume text,
  page_label text,                           -- printed page number
  body text not null,
  footnotes text,
  needs_review boolean not null default false,
  primary key (resource_id, seq)
);

create table chunks (
  id bigint generated always as identity primary key,
  resource_id bigint not null references resources(id) on delete cascade,
  lesson_id bigint references lessons(id) on delete cascade,
  start_s real, end_s real,
  seq_from int, seq_to int, page_label text, volume text,
  heading_path text,
  content text not null,
  content_hash text not null,
  embedding_model text,
  embedding halfvec(1536),
  tsv tsvector generated always as (
    to_tsvector('simple'::regconfig, ar_norm(content)) ||
    to_tsvector('arabic'::regconfig, content)) stored,
  check ((lesson_id is not null and start_s is not null) or seq_from is not null),
  unique (resource_id, content_hash)
);
create index chunks_tsv on chunks using gin (tsv);
create index chunks_vec on chunks using hnsw (embedding halfvec_cosine_ops);
create index on chunks(resource_id);

create table quran_ayat (                    -- Tanzil "simple clean" text
  sura int not null, aya int not null,
  content text not null,
  content_norm text generated always as (ar_norm(content)) stored,
  primary key (sura, aya)
);

-- ---------- learner ----------
create table profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table enrollments (
  user_id uuid not null references auth.users(id) on delete cascade,
  science_id bigint not null references sciences(id) on delete cascade,
  weekly_minutes int,
  started_at timestamptz not null default now(),
  last_opened_at timestamptz not null default now(),
  primary key (user_id, science_id)
);

-- Which option the learner picked in a 'choose' group
create table option_choices (
  user_id uuid not null references auth.users(id) on delete cascade,
  group_id bigint not null references step_groups(id) on delete cascade,
  option_no int not null,
  primary key (user_id, group_id, option_no)
);

create table lesson_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  lesson_id bigint not null references lessons(id) on delete cascade,
  position_s int not null default 0,
  watched int4multirange not null default '{}',
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, lesson_id)
);

create table book_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  resource_id bigint not null references resources(id) on delete cascade,
  last_seq int not null default 1,
  read_pages int4multirange not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (user_id, resource_id)
);

create table item_completions (              -- manual "I finished this"
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id bigint not null references items(id) on delete cascade,
  completed_at timestamptz not null default now(),
  primary key (user_id, item_id)
);

create table notes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  lesson_id bigint references lessons(id) on delete cascade,
  at_s int,
  resource_id bigint references resources(id) on delete cascade,
  page_seq int,
  quote text,
  body text not null default '',
  is_bookmark boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (lesson_id is not null or resource_id is not null)
);
create index on notes(user_id, lesson_id);
create index on notes(user_id, resource_id);

-- ---------- assistant ----------
create table trusted_sources (
  id bigint generated always as identity primary key,
  name text not null,
  host text unique not null,                  -- exact host, e.g. 'www.alukah.net'
  access text not null check (access in ('web','api')),
  verbatim_only boolean not null default false, -- licence forbids rewording
  approved_by text,                           -- who vouched for it
  approved_at timestamptz,
  enabled boolean not null default false,
  check (not enabled or approved_by is not null)
);

-- which topics a source may be used for
create table trusted_source_topics (
  source_id bigint not null references trusted_sources(id) on delete cascade,
  science_id bigint not null references sciences(id) on delete cascade,
  primary key (source_id, science_id)
);

-- Outside references can never be attached to an explain_only topic (fiqh)
create or replace function guard_explain_only() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'trusted_source_topics' then
    if exists (select 1 from sciences where id = new.science_id and assistant_mode = 'explain_only') then
      raise exception 'outside references are not allowed for an explain_only topic';
    end if;
  elsif new.assistant_mode = 'explain_only' then
    delete from trusted_source_topics where science_id = new.id;
  end if;
  return new;
end $$;
create trigger no_outside_refs before insert or update on trusted_source_topics
  for each row execute function guard_explain_only();
create trigger clear_outside_refs after update of assistant_mode on sciences
  for each row execute function guard_explain_only();

create table conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text,
  topic_id bigint not null references sciences(id) on delete cascade, -- fixed for the conversation
  lesson_id bigint references lessons(id) on delete set null,
  resource_id bigint references resources(id) on delete set null,
  created_at timestamptz not null default now()
);

create table messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  blocks jsonb not null,       -- [{text, citations:[{n, kind:'app'|'web'|'api', chunk_id|url, title, quote}]}]
  outcome answer_outcome,
  model text, input_tokens int, output_tokens int, latency_ms int,
  retrieved_chunk_ids bigint[],
  feedback smallint check (feedback in (-1,1)),
  feedback_note text,
  created_at timestamptz not null default now()
);
create index on messages(conversation_id, id);

create table daily_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  questions int not null default 0,
  primary key (user_id, day)
);

create table reports (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('broken_video','text_error','wrong_answer','rights','other')),
  lesson_id bigint references lessons(id) on delete cascade,
  resource_id bigint references resources(id) on delete cascade,
  message_id bigint references messages(id) on delete cascade,
  body text,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

-- Atomic quota: returns true when the question is allowed
create or replace function take_question(p_user uuid, p_limit int) returns boolean
language sql as $$
  with up as (
    insert into daily_usage as d (user_id, day, questions)
    values (p_user, (now() at time zone 'Asia/Jerusalem')::date, 1)
    on conflict (user_id, day) do update set questions = d.questions + 1
      where d.questions < p_limit
    returning 1)
  select exists (select 1 from up)
$$;

-- ---------- hybrid search: vector + full text, fused with RRF ----------
create or replace function search_chunks(
  q text, q_vec halfvec(1536),
  p_resource_ids bigint[] default null,
  p_lesson_id bigint default null,
  p_limit int default 40)
returns table (chunk_id bigint, score double precision)
language plpgsql stable as $$
declare tq tsquery;
begin
  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);
  perform set_config('hnsw.ef_search', '100', true);
  -- OR the words: a question must not need every word to match
  tq := nullif(concat_ws(' | ',
          nullif(replace(plainto_tsquery('simple', ar_norm(q))::text, '&', '|'), ''),
          nullif(replace(plainto_tsquery('arabic', q)::text, '&', '|'), '')), '')::tsquery;
  return query
  with ok as materialized (
    select r.id from resources r
    where r.status = 'published' and madhhab_on(r.madhhab)
      and r.rights in ('public_domain','licensed','permission_granted','embed_only')
      and (p_resource_ids is null or r.id = any(p_resource_ids))),
  v as (
    select c.id, row_number() over (order by c.embedding <=> q_vec) rn
    from (select c0.id, c0.embedding from chunks c0
          where c0.embedding is not null
            and c0.resource_id in (select ok.id from ok)
            and (p_lesson_id is null or c0.lesson_id = p_lesson_id)
          order by c0.embedding <=> q_vec limit 60) c),
  f as (
    select t.id, row_number() over (order by t.rank desc) rn
    from (select c1.id, ts_rank_cd(c1.tsv, tq, 1) rank from chunks c1
          where tq is not null and c1.tsv @@ tq
            and c1.resource_id in (select ok.id from ok)
            and (p_lesson_id is null or c1.lesson_id = p_lesson_id)
          order by rank desc limit 60) t)
  select coalesce(v.id, f.id),
         (coalesce(1.0/(60+v.rn),0) + coalesce(1.0/(60+f.rn),0))::double precision s
  from v full join f on v.id = f.id
  order by s desc limit p_limit;
end $$;

-- ---------- row level security ----------
do $$
declare t text;
begin
  -- learner tables: a user sees and edits only their own rows
  foreach t in array array['enrollments','option_choices','lesson_progress','book_progress',
                           'item_completions','notes','conversations'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy own_rows on %I for all to authenticated
                    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
  -- server-written tables: read own rows only; writes go through the server
  foreach t in array array['messages','daily_usage','profiles'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy read_own on %I for select to authenticated
                    using (user_id = (select auth.uid()))', t);
  end loop;
  -- content tables: no policy = only the server can read
  foreach t in array array['transcript_segments','book_pages','chunks','quran_ayat','reports',
                           'trusted_sources','trusted_source_topics'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
  -- catalogue: public read
  foreach t in array array['people','prerequisites','step_groups','madhhabs'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy public_read on %I for select using (true)', t);
  end loop;
end $$;
alter table sciences  enable row level security;
alter table stages    enable row level security;
alter table resources enable row level security;
alter table lessons   enable row level security;
alter table items     enable row level security;
alter table book_sections enable row level security;
create policy published on sciences  for select using (status = 'published' and madhhab_on(madhhab));
create policy published on resources for select using (status = 'published' and madhhab_on(madhhab));
create policy published on stages    for select using
  (exists (select 1 from sciences s where s.id = science_id));
create policy published on lessons   for select using
  (exists (select 1 from resources r where r.id = resource_id));
create policy published on items     for select using
  (exists (select 1 from resources r where r.id = resource_id));
create policy published on book_sections for select using
  (exists (select 1 from resources r where r.id = resource_id));
-- The subqueries above are themselves filtered by the policies on sciences and resources.

revoke execute on function take_question(uuid,int) from public, anon, authenticated;
revoke execute on function search_chunks(text,halfvec,bigint[],bigint,int) from public, anon, authenticated;
grant execute on function take_question(uuid,int) to service_role;
grant execute on function search_chunks(text,halfvec,bigint[],bigint,int) to service_role;
