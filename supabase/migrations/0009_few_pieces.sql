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
