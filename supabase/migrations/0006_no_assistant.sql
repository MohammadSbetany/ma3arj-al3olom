-- 0006_no_assistant.sql : the study assistant is gone, by the owner's decision (27 December 2026),
-- with everything only it used. Search by words, transcripts and learner progress stay.

drop trigger if exists no_outside_refs on trusted_source_topics;
drop trigger if exists clear_outside_refs on sciences;
drop function if exists guard_explain_only();
drop function if exists take_question(uuid, int);
drop function if exists return_question(uuid);
drop function if exists quran_has(text);
do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc where proname = 'search_chunks' and pronamespace = 'public'::regnamespace loop
    execute format('drop function %s', f);
  end loop;
end $$;

alter table reports drop column if exists message_id;
update reports set kind = 'other' where kind = 'wrong_answer';
alter table reports drop constraint if exists reports_kind_check;
alter table reports add constraint reports_kind_check check (kind in ('broken_video','text_error','rights','other'));

drop table if exists trusted_source_topics, trusted_sources, messages, conversations, daily_usage, quran_ayat;
alter table chunks drop column if exists embedding, drop column if exists embedding_model;
drop extension if exists vector;

create or replace function import_science(x jsonb) returns void language plpgsql as $$
declare sid bigint; stid bigint; gid bigint; s jsonb; g jsonb; i jsonb; gi int; ii int;
begin
  insert into sciences as c (slug, parent_id, title, summary, author_note, madhhab,
      source_page_from, source_page_to, sort, status)
  values (x->>'slug', (select id from sciences where slug = x->>'parent'), x->>'title', x->>'summary',
      x->>'author_note', x->>'madhhab', (x->'source_pages'->>0)::int, (x->'source_pages'->>1)::int,
      (x->>'sort')::int, 'published')
  on conflict (slug) do update set
      parent_id = excluded.parent_id, title = excluded.title, summary = excluded.summary,
      author_note = excluded.author_note, madhhab = excluded.madhhab, source_page_from = excluded.source_page_from,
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

alter table sciences drop column assistant_mode, drop column is_topic;
drop type if exists assistant_mode;
drop type if exists answer_outcome;

-- ---------- names stored in their normalised form, so a search does not recompute it for every row ----------
alter table sciences  add column title_norm text generated always as (ar_norm(title)) stored;
alter table resources add column title_norm text generated always as (ar_norm(title)) stored;
alter table lessons   add column title_norm text generated always as (ar_norm(title)) stored;
alter table people    add column name_norm  text generated always as (ar_norm(name)) stored;
