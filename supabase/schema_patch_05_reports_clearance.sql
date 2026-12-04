-- =====================================================================
-- PATCH 05: Reports, clearance, announcements, notifications (Step 6)
-- Run AFTER patches 01–04. Safe to run more than once.
-- Tested on Postgres 16 with Supabase auth/storage stand-ins.
-- =====================================================================

-- ---------------------------------------------------------------------
-- A. REPORTS
-- ---------------------------------------------------------------------

-- Fix: staff read reports only through reports_staff_view, so policies that
-- look up public.reports directly could never pass for staff. This helper
-- checks access without going through RLS.
create or replace function public.can_see_report(p_report uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.reports r
                 where r.id = p_report and (r.reporter_id = auth.uid() or public.is_staff()))
$$;

drop policy if exists report_updates_read   on public.report_updates;
drop policy if exists report_updates_insert on public.report_updates;
drop policy if exists report_files_read     on public.report_attachments;
create policy report_updates_read   on public.report_updates for select using (public.can_see_report(report_id));
create policy report_updates_insert on public.report_updates for insert
  with check (author_id = auth.uid() and public.can_see_report(report_id));
create policy report_files_read     on public.report_attachments for select using (public.can_see_report(report_id));

-- Students file reports through this function (it can look up the student number
-- of the person being reported without exposing other students' records).
create or replace function public.submit_report(
  p_type report_type, p_title text, p_details text, p_anonymous boolean,
  p_location text default null, p_happened_at timestamptz default null, p_respondent_no text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_resp uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if nullif(trim(p_respondent_no), '') is not null then
    select id into v_resp from public.students where student_no = trim(p_respondent_no);
    if v_resp is null then raise exception 'No student found with number %', trim(p_respondent_no); end if;
    if v_resp = auth.uid() then raise exception 'You cannot name yourself in a report'; end if;
  end if;
  insert into public.reports (reporter_id, type, title, details, is_anonymous, location, happened_at, respondent_student_id, school_year_id)
  values (auth.uid(), p_type, trim(p_title), trim(p_details), coalesce(p_anonymous, false), nullif(trim(p_location), ''),
          p_happened_at, v_resp, (select id from public.school_years where is_current))
  returning id into v_id;
  return v_id;
end $$;

-- Staff change status / note / assignment (staff cannot update public.reports
-- directly because they cannot SELECT it; this keeps the anonymity rule).
create or replace function public.staff_update_report(
  p_report uuid, p_status report_status, p_note text default null, p_assign_me boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare v_reporter uuid; v_old report_status; v_title text;
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  select reporter_id, status, title into v_reporter, v_old, v_title from public.reports where id = p_report;
  if not found then raise exception 'Report not found'; end if;
  if p_status in ('resolved', 'dismissed') and coalesce(trim(p_note), '') = '' then
    raise exception 'Add a resolution note before closing the report';
  end if;
  update public.reports
     set status = p_status,
         resolution_note = coalesce(nullif(trim(p_note), ''), resolution_note),
         assigned_to = case when p_assign_me then auth.uid() else assigned_to end,
         updated_at = now()
   where id = p_report;
  if p_status <> v_old then
    insert into public.notifications (user_id, title, body, link)
    values (v_reporter, 'Report update: ' || replace(p_status::text, '_', ' '), v_title, '/reports');
  end if;
end $$;

-- Thread with anonymity: staff never see who an anonymous reporter is
-- (super admin can), not even through the reporter's own replies.
create or replace view public.report_thread as
select u.id, u.report_id, u.body, u.created_at,
       (u.author_id = r.reporter_id) as from_reporter,
       (u.author_id = auth.uid())    as is_mine,
       case
         when u.author_id = auth.uid() then 'You'
         when u.author_id = r.reporter_id and r.is_anonymous and not public.is_super_admin() and u.author_id <> auth.uid()
           then 'Anonymous reporter'
         else coalesce(nullif(trim(p.first_name || ' ' || p.last_name), ''), 'Staff')
       end as author_name
from public.report_updates u
join public.reports r  on r.id = u.report_id
join public.profiles p on p.id = u.author_id
where public.can_see_report(u.report_id);

-- Reply notifications
create or replace function public.notify_report_reply()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select reporter_id, assigned_to, title into r from public.reports where id = new.report_id;
  if new.author_id <> r.reporter_id then
    insert into public.notifications (user_id, title, body, link)
    values (r.reporter_id, 'New reply on your report', r.title, '/reports');
  elsif r.assigned_to is not null then
    insert into public.notifications (user_id, title, body, link)
    values (r.assigned_to, 'Reporter replied', r.title, '/reports');
  end if;
  return new;
end $$;
drop trigger if exists report_reply_notify on public.report_updates;
create trigger report_reply_notify after insert on public.report_updates
  for each row execute function public.notify_report_reply();

-- ---------------------------------------------------------------------
-- B. CLEARANCE
-- ---------------------------------------------------------------------
create or replace view public.clearance_queue as
select c.id as clearance_id, c.student_id, c.school_year_id, sy.label as school_year, c.created_at,
       st.student_no, p.first_name, p.last_name, pr.code as program, st.year_level,
       (select count(*) from public.clearance_offices)::int as offices_total,
       (select count(*) from public.clearance_signoffs s where s.clearance_id = c.id and s.status = 'cleared')::int as offices_cleared,
       (select count(*) from public.clearance_signoffs s where s.clearance_id = c.id and s.status = 'blocked')::int as offices_blocked,
       (select count(*) from public.reports r where r.respondent_student_id = c.student_id
          and r.status in ('submitted', 'under_review'))::int as open_reports
from public.clearances c
join public.school_years sy on sy.id = c.school_year_id
join public.students st     on st.id = c.student_id
join public.profiles p      on p.id = st.id
left join public.programs pr on pr.id = st.program_id
where public.is_staff();

create or replace function public.notify_clearance_signoff()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_student uuid; v_office text;
begin
  select student_id into v_student from public.clearances where id = new.clearance_id;
  select name into v_office from public.clearance_offices where id = new.office_id;
  if new.status <> 'pending' then
    insert into public.notifications (user_id, title, body, link)
    values (v_student, v_office || case when new.status = 'cleared' then ' cleared you' else ' needs action' end,
            coalesce(new.remark, case when new.status = 'cleared' then 'One step closer to full clearance.' else 'See remarks on your clearance.' end),
            '/clearance');
  end if;
  return new;
end $$;
drop trigger if exists clearance_signoff_notify on public.clearance_signoffs;
create trigger clearance_signoff_notify after insert or update on public.clearance_signoffs
  for each row execute function public.notify_clearance_signoff();

-- A blocked sign-off must say why
create or replace function public.sign_clearance(p_clearance uuid, p_office int, p_status signoff_status, p_remark text default null)
returns void language plpgsql security definer set search_path = public as $$
declare sid uuid; oname text;
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  select student_id into sid from public.clearances where id = p_clearance;
  if sid is null then raise exception 'Clearance not found'; end if;
  select name into oname from public.clearance_offices where id = p_office;
  if oname is null then raise exception 'Office not found'; end if;
  if p_status = 'blocked' and coalesce(trim(p_remark), '') = '' then raise exception 'Write what the student needs to settle'; end if;
  if p_status = 'cleared' and (oname ilike '%guidance%' or oname ilike '%discipline%') then
    if exists (select 1 from public.reports where respondent_student_id = sid and status in ('submitted', 'under_review')) then
      raise exception 'Student has unresolved reports; resolve them before clearing this office';
    end if;
  end if;
  insert into public.clearance_signoffs (clearance_id, office_id, status, remark, signed_by, signed_at)
  values (p_clearance, p_office, p_status, nullif(trim(p_remark), ''), auth.uid(), now())
  on conflict (clearance_id, office_id)
  do update set status = excluded.status, remark = excluded.remark, signed_by = excluded.signed_by, signed_at = excluded.signed_at;
end $$;

-- Staff names on sign-offs for the student (who signed)
create or replace view public.my_clearance as
select c.id as clearance_id, c.school_year_id, o.id as office_id, o.name as office, o.sort,
       coalesce(s.status, 'pending'::signoff_status) as status, s.remark, s.signed_at,
       nullif(trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), '') as signed_by_name
from public.clearances c
cross join public.clearance_offices o
left join public.clearance_signoffs s on s.clearance_id = c.id and s.office_id = o.id
left join public.profiles p on p.id = s.signed_by
where c.student_id = auth.uid();

-- ---------------------------------------------------------------------
-- C. NOTIFICATIONS for things that already happen elsewhere
-- ---------------------------------------------------------------------
-- New school announcement -> students (of that program, or everyone)
create or replace function public.notify_announcement()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (user_id, title, body, link)
  select s.id, case when new.important then 'Important: ' else 'Announcement: ' end || new.title, left(new.body, 140), '/announcements'
  from public.students s join public.profiles p on p.id = s.id and p.is_active
  where new.program_id is null or s.program_id = new.program_id;
  return new;
end $$;
drop trigger if exists announcement_notify on public.announcements;
create trigger announcement_notify after insert on public.announcements
  for each row execute function public.notify_announcement();

-- New class post -> officially enrolled students of that class
create or replace function public.notify_class_post()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  select c.code into v_code from public.sections s join public.courses c on c.id = s.course_id where s.id = new.section_id;
  insert into public.notifications (user_id, title, body, link)
  select e.student_id, v_code || ': new ' || new.type::text, new.title, '/subjects/' || new.section_id
  from public.enrollment_items i join public.enrollments e on e.id = i.enrollment_id and e.status = 'approved'
  where i.section_id = new.section_id;
  return new;
end $$;
drop trigger if exists class_post_notify on public.posts;
create trigger class_post_notify after insert on public.posts
  for each row execute function public.notify_class_post();

-- Document verified / rejected -> student
create or replace function public.notify_document_review()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_label text;
begin
  if new.status is distinct from old.status and new.status in ('verified', 'rejected') then
    select label into v_label from public.requirement_types where id = new.requirement_id;
    insert into public.notifications (user_id, title, body, link)
    values (new.student_id, v_label || case when new.status = 'verified' then ' verified' else ' needs a new upload' end,
            coalesce(new.remark, case when new.status = 'verified' then 'Checked by the Registrar.' else 'Please upload a clearer copy.' end),
            '/requirements');
  end if;
  return new;
end $$;
drop trigger if exists document_review_notify on public.documents;
create trigger document_review_notify after update on public.documents
  for each row execute function public.notify_document_review();

-- ---------------------------------------------------------------------
-- D. GRANTS
-- ---------------------------------------------------------------------
grant select on public.report_thread, public.clearance_queue, public.my_clearance to authenticated;
grant execute on function public.can_see_report(uuid) to authenticated;
grant execute on function public.submit_report(report_type, text, text, boolean, text, timestamptz, text) to authenticated;
grant execute on function public.staff_update_report(uuid, report_status, text, boolean) to authenticated;
grant execute on function public.sign_clearance(uuid, int, signoff_status, text) to authenticated;
