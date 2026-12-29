-- One learner could fill the database with progress: thousands of watched stretches that never touch each other were kept as they
-- came, for every lesson. Now a row of progress holds at most 200 pieces, whoever writes it and however.

-- The same stretches in at most p_max pieces: the widest gaps stay open and the narrowest are closed.
-- So what is watched or read never shrinks, and grows only by gaps a learner would not notice. A value that fits comes back untouched.
create or replace function few_pieces(m int4multirange, p_max int) returns int4multirange
language sql immutable as $$
  select case when (select count(*) from unnest(m)) <= p_max then m else (
    select range_agg(int4range(lo, hi)) from (
      select min(lo) lo, max(hi) hi from (
        -- a stretch opens a new piece when it is the first one, or when the gap before it is among the widest
        select lo, hi, count(*) filter (where gap is null or place < p_max) over (order by lo) part from (
          select lo, hi, gap, row_number() over (order by gap desc nulls last, lo) place from (
            select lower(r) lo, upper(r) hi, lower(r) - lag(upper(r)) over (order by lower(r)) gap from unnest(m) r
          ) a
        ) b
      ) c group by part
    ) d
  ) end
$$;

-- Applied to every write of the two tables, so that no way of saving (a new lesson, two devices merged, a mark taken back) is left out,
-- and a row that is already too long is put right at its next save.
create or replace function keep_few_pieces() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'lesson_progress' then new.watched := few_pieces(new.watched, 200);
  else new.read_pages := few_pieces(new.read_pages, 200);
  end if;
  return new;
end $$;

drop trigger if exists few_pieces on lesson_progress;
create trigger few_pieces before insert or update of watched on lesson_progress
  for each row execute function keep_few_pieces();
drop trigger if exists few_pieces on book_progress;
create trigger few_pieces before insert or update of read_pages on book_progress
  for each row execute function keep_few_pieces();

revoke execute on function few_pieces(int4multirange,int), keep_few_pieces() from public, anon, authenticated;
grant execute on function few_pieces(int4multirange,int), keep_few_pieces() to service_role;

-- rows that are too long today
update lesson_progress set watched = watched where (select count(*) from unnest(watched)) > 200;
update book_progress set read_pages = read_pages where (select count(*) from unnest(read_pages)) > 200;

-- The site search follows the same rule as the pages it leads to. A book's text is shown by the reader for three rights only
-- (HOSTABLE in lib/catalog.ts), and the search also took 'embed_only', the right to show a book in the Internet Archive's own reader.
-- That right still opens a lesson's transcript, beside its video, so it still counts for the text of lessons.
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
    and (r.rights in ('public_domain','licensed','permission_granted') or (r.rights = 'embed_only' and c.lesson_id is not null))
    and (p_resource_ids is null or r.id = any(p_resource_ids))
  order by s desc, c.id limit p_limit;
end $$;
revoke execute on function search_text(text,bigint[],int) from public, anon, authenticated;
grant execute on function search_text(text,bigint[],int) to service_role;
