-- PATCH 02: let logged-in users reach the tables (RLS still controls which rows)
-- Already run on 2026-12-04. Kept here so the project's SQL is complete.
grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- The QR verify page works without login
grant execute on function public.verify_registration(text) to anon;

-- Same rules for anything we add later
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;
alter default privileges in schema public grant execute on functions to authenticated;
