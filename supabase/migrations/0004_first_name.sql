-- 0004_first_name.sql : a new learner writes a name at the first login, so the email no longer stands in for one
create or replace function new_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;
