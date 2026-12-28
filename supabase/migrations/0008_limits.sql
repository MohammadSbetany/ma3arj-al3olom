-- A learner can reach the database directly with their own pass, past the app's limits, so nothing open to them may grow without end.
-- The notes page is gone and the app never writes here; old notes stay readable by their owner.
revoke insert, update, delete on notes from authenticated;
alter table option_choices add constraint option_choices_number check (option_no between 1 and 100);
