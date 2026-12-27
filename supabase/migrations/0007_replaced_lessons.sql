-- A series whose lessons were replaced twice stopped the import: two lessons that had left claimed the same number.
create or replace function import_resource(x jsonb) returns bigint language plpgsql as $$
declare rid bigint; l jsonb; n int; low int;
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
    -- free the numbers first, then write the current order. Lessons that left earlier already hold numbers below zero,
    -- so the others go below the lowest of them
    select least(min(number), 0) into low from lessons where resource_id = rid;
    update lessons set number = low - 1 - number where resource_id = rid and number >= 0;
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
