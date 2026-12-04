-- =====================================================================
-- PATCH 07: Re-upload documents, staff-managed subjects, safe sign-ups
-- Run AFTER patches 01–06. Safe to run more than once.
-- Tested on Postgres 16 with Supabase auth/storage stand-ins.
-- =====================================================================

-- 1. Students can replace a document while it is under review or rejected
--    (not after it's verified). Replacing always sends it back to "pending".
drop policy if exists documents_own_replace on public.documents;
create policy documents_own_replace on public.documents for update
  using (student_id = auth.uid() and status in ('pending', 'rejected'))
  with check (student_id = auth.uid() and status = 'pending');

-- ...and a student can only change the file itself, nothing else on the row.
create or replace function public.guard_document_student_edit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_staff() or auth.uid() is null then return new; end if;
  new.student_id     := old.student_id;
  new.school_year_id := old.school_year_id;
  new.requirement_id := old.requirement_id;
  new.status         := 'pending';
  new.remark         := null;
  new.reviewed_by    := null;
  new.reviewed_at    := null;
  return new;
end $$;
drop trigger if exists documents_guard_student_edit on public.documents;
create trigger documents_guard_student_edit before update on public.documents
  for each row execute function public.guard_document_student_edit();

-- 2. Subjects (courses) are managed by staff in the app. Tidy what they type.
create or replace function public.tidy_course()
returns trigger language plpgsql as $$
begin
  new.code  := upper(regexp_replace(trim(new.code), '\s+', '', 'g'));
  new.title := regexp_replace(trim(new.title), '\s+', ' ', 'g');
  if new.code !~ '^[A-Z0-9-]{2,15}$' then raise exception 'Subject code must be 2–15 letters/numbers, e.g. IT102'; end if;
  if char_length(new.title) < 3 then raise exception 'Subject title is too short'; end if;
  if new.units > 9 then raise exception 'Units must be between 0.5 and 9'; end if;
  return new;
end $$;
drop trigger if exists courses_tidy on public.courses;
create trigger courses_tidy before insert or update on public.courses
  for each row execute function public.tidy_course();

-- How many sections use each subject (so the app can say why a delete is blocked)
create or replace view public.course_usage as
select c.id, c.code, c.title, c.units,
       (select count(*) from public.sections s where s.course_id = c.id)::int as sections
from public.courses c
where auth.uid() is not null;
grant select on public.course_usage to authenticated;

-- 3. Sign-up: one email = one account, but an UNCONFIRMED sign-up must never
--    lock the real owner out. Before signing up, the app calls this to remove an
--    abandoned sign-up for that email: never confirmed and never signed in.
--    Confirmed accounts are never touched.
create or replace function public.clear_unconfirmed_signup(p_email text)
returns boolean language plpgsql security definer set search_path = public, auth as $$
declare n int;
begin
  delete from auth.users u
   where lower(u.email) = lower(trim(p_email))
     and u.email_confirmed_at is null
     and u.last_sign_in_at is null;
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke all on function public.clear_unconfirmed_signup(text) from public;
grant execute on function public.clear_unconfirmed_signup(text) to anon, authenticated;
