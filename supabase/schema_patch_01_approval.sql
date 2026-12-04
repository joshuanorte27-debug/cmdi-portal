-- =====================================================================
-- PATCH 01: Staff approval before a student can enroll
-- Run AFTER schema.sql (SQL Editor > New query > paste > Run).
-- Written without a Postgres instance to test against; if a statement
-- errors, send me the message and I will fix that block.
--
-- Flow:
--   sign up -> profile (pending) -> upload documents
--   -> STAFF reviews eligibility -> approve_admission  (student becomes 'active')
--   -> student picks subjects -> submit_enrollment
--   -> STAFF approve_enrollment (student becomes 'enrolled' + QR code works)
-- Nobody becomes 'enrolled' by signing up, and status cannot be edited by hand.
-- =====================================================================

-- 1. Admission fields on students ---------------------------------------
create type admission_status as enum ('pending', 'approved', 'rejected');

alter table public.students
  add column admission_status admission_status not null default 'pending',
  add column admission_remark text,
  add column admitted_by      uuid references public.profiles(id),
  add column admitted_at      timestamptz;

-- 2. Audit log (who approved / rejected what, and when) -------------------
create table public.audit_log (
  id           bigserial primary key,
  actor_id     uuid references public.profiles(id),
  action       text not null,
  target_table text,
  target_id    text,
  detail       jsonb,
  created_at   timestamptz not null default now()
);
alter table public.audit_log enable row level security;
create policy audit_read on public.audit_log for select using (public.is_super_admin());
-- no insert policy on purpose: only the SECURITY DEFINER functions below can write

-- 3. Guard: status/admission fields can only change through the functions --
create or replace function public.guard_student_admin_fields()
returns trigger language plpgsql as $$
declare via_rpc boolean := coalesce(current_setting('app.via_rpc', true), '') = 'on';
begin
  if via_rpc then return new; end if;
  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.admission_status := 'pending';
    new.admission_remark := null; new.admitted_by := null; new.admitted_at := null;
  elsif new.status is distinct from old.status
     or new.admission_status is distinct from old.admission_status
     or new.admitted_by is distinct from old.admitted_by
     or new.admitted_at is distinct from old.admitted_at then
    raise exception 'Status changes must go through the approval functions';
  end if;
  return new;
end $$;

create trigger students_guard
  before insert or update on public.students
  for each row execute function public.guard_student_admin_fields();

-- 4. Eligibility checklist (staff only; also shown in the staff UI) -------
create or replace function public.check_eligibility(p_student uuid, p_school_year int default null)
returns table (rule text, passed boolean, detail text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_year int; v_s public.students; v_total int; v_ok int; v_open int; v_prev int;
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  v_year := coalesce(p_school_year, (select id from public.school_years where is_current));
  select * into v_s from public.students where id = p_student;
  if not found then
    return query select 'Profile completed'::text, false, 'Student has not finished setting up their profile'::text;
    return;
  end if;

  return query select 'Profile completed'::text,
    (v_s.program_id is not null and v_s.privacy_consent_at is not null),
    (case when v_s.program_id is null then 'No program selected'
          when v_s.privacy_consent_at is null then 'Data privacy consent missing'
          else 'OK' end)::text;

  select count(*) into v_total from public.requirement_types where required;
  select count(*) into v_ok from public.requirement_types rt
   where rt.required and exists (
     select 1 from public.documents d
     where d.student_id = p_student and d.school_year_id = v_year
       and d.requirement_id = rt.id and d.status = 'verified');
  return query select 'Required documents verified'::text, (v_ok = v_total),
    (v_ok || ' of ' || v_total || ' verified')::text;

  select count(*) into v_open from public.reports
   where respondent_student_id = p_student and status in ('submitted', 'under_review');
  return query select 'No unresolved reports'::text, (v_open = 0),
    (case when v_open = 0 then 'OK' else v_open || ' open report(s)' end)::text;

  select id into v_prev from public.school_years where id < v_year order by id desc limit 1;
  if v_prev is not null
     and exists (select 1 from public.clearances where student_id = p_student and school_year_id = v_prev) then
    return query select 'Previous year clearance'::text, public.is_cleared(p_student, v_prev),
      (case when public.is_cleared(p_student, v_prev) then 'Cleared' else 'Incomplete' end)::text;
  end if;

  return query select 'Not graduated'::text, (v_s.status <> 'graduated'),
    (case when v_s.status = 'graduated' then 'Already graduated' else 'OK' end)::text;
end $$;

-- 5. Staff approves or rejects the student's ACCOUNT (admission) ----------
create or replace function public.approve_admission(
  p_student uuid, p_approve boolean, p_remark text default null, p_override boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare failed text;
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  perform set_config('app.via_rpc', 'on', true);

  if p_approve then
    select string_agg(c.rule || ' (' || c.detail || ')', '; ') into failed
      from public.check_eligibility(p_student) c where not c.passed;
    if failed is not null and not (p_override and public.is_super_admin() and coalesce(trim(p_remark), '') <> '') then
      raise exception 'Not eligible: %', failed;
    end if;
    update public.students
       set admission_status = 'approved',
           status = case when status = 'pending' then 'active' else status end,
           admission_remark = p_remark, admitted_by = auth.uid(), admitted_at = now()
     where id = p_student;
  else
    if coalesce(trim(p_remark), '') = '' then raise exception 'A reason is required when rejecting'; end if;
    update public.students
       set admission_status = 'rejected', admission_remark = p_remark,
           admitted_by = auth.uid(), admitted_at = now()
     where id = p_student;
  end if;
  if not found then raise exception 'Student not found'; end if;

  insert into public.audit_log (actor_id, action, target_table, target_id, detail)
  values (auth.uid(), case when p_approve then 'admission_approved' else 'admission_rejected' end,
          'students', p_student::text,
          jsonb_build_object('remark', p_remark, 'override', p_override, 'unmet', failed));

  insert into public.notifications (user_id, title, body, link)
  values (p_student,
    case when p_approve then 'Account approved' else 'Account needs changes' end,
    case when p_approve then 'You are cleared to enroll. Choose your subjects.'
         else coalesce(p_remark, 'Please check your documents and resubmit.') end,
    case when p_approve then '/enrollment' else '/requirements' end);
end $$;

-- Student asks for another review after fixing documents
create or replace function public.resubmit_admission()
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.current_role_name() <> 'student' then raise exception 'Students only'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.students set admission_status = 'pending'
   where id = auth.uid() and admission_status = 'rejected';
end $$;

-- Staff-only status changes that are not enrollment (drop, graduate, reactivate)
create or replace function public.set_student_status(p_student uuid, p_status student_status, p_remark text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  if p_status not in ('active', 'dropped', 'graduated') then
    raise exception 'Use approve_admission / approve_enrollment for pending and enrolled';
  end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.students set status = p_status where id = p_student;
  insert into public.audit_log (actor_id, action, target_table, target_id, detail)
  values (auth.uid(), 'status_changed', 'students', p_student::text,
          jsonb_build_object('status', p_status, 'remark', p_remark));
end $$;

-- 6. Students cannot self-edit program/year after approval -----------------
create or replace function public.complete_student_profile(p_program int, p_year int, p_consent boolean)
returns public.students language plpgsql security definer set search_path = public as $$
declare s public.students;
begin
  if public.current_role_name() <> 'student' then raise exception 'Students only'; end if;
  if not p_consent then raise exception 'Data privacy consent is required'; end if;
  if exists (select 1 from public.students where id = auth.uid() and admission_status = 'approved') then
    raise exception 'Your profile is locked after approval. Ask the registrar to change it.';
  end if;
  insert into public.students (id, student_no, program_id, year_level, privacy_consent_at)
  values (auth.uid(), '', p_program, p_year, now())
  on conflict (id) do update set program_id = excluded.program_id, year_level = excluded.year_level
  returning * into s;
  return s;
end $$;

-- 7. Enrollment can only be SUBMITTED by an approved student ---------------
create or replace function public.require_admission()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'submitted' and not exists (
    select 1 from public.students where id = new.student_id and admission_status = 'approved'
  ) then
    raise exception 'Your account has not been approved by the registrar yet';
  end if;
  return new;
end $$;

create trigger enrollments_require_admission
  before insert or update on public.enrollments
  for each row execute function public.require_admission();

-- 8. Enrollment approval re-checks eligibility (replaces the old version) ---
drop function if exists public.approve_enrollment(uuid, boolean);

create or replace function public.approve_enrollment(
  p_enrollment uuid, p_approve boolean, p_remark text default null, p_override boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare e record; failed text;
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  perform set_config('app.via_rpc', 'on', true);

  select en.id, en.student_id, en.status, t.school_year_id into e
    from public.enrollments en join public.terms t on t.id = en.term_id
   where en.id = p_enrollment;
  if not found then raise exception 'Enrollment not found'; end if;
  if e.status <> 'submitted' then raise exception 'Only submitted enrollments can be reviewed'; end if;

  if p_approve then
    select string_agg(c.rule || ' (' || c.detail || ')', '; ') into failed
      from public.check_eligibility(e.student_id, e.school_year_id) c where not c.passed;
    if failed is not null and not (p_override and public.is_super_admin() and coalesce(trim(p_remark), '') <> '') then
      raise exception 'Not eligible: %', failed;
    end if;
  elsif coalesce(trim(p_remark), '') = '' then
    raise exception 'A reason is required when rejecting';
  end if;

  update public.enrollments
     set status = case when p_approve then 'approved' else 'rejected' end::enroll_status,
         approved_by = auth.uid(), approved_at = now()
   where id = p_enrollment;

  if p_approve then
    update public.students set status = 'enrolled' where id = e.student_id;
  end if;

  insert into public.audit_log (actor_id, action, target_table, target_id, detail)
  values (auth.uid(), case when p_approve then 'enrollment_approved' else 'enrollment_rejected' end,
          'enrollments', p_enrollment::text,
          jsonb_build_object('remark', p_remark, 'override', p_override, 'unmet', failed));

  insert into public.notifications (user_id, title, body, link)
  values (e.student_id,
    case when p_approve then 'Enrollment approved' else 'Enrollment needs changes' end,
    case when p_approve then 'You are officially enrolled. Your COR with QR code is ready.'
         else coalesce(p_remark, 'Please review and resubmit your enrollment.') end,
    case when p_approve then '/cor' else '/enrollment' end);
end $$;

-- 9. Queue for the staff "Pending approvals" screen ------------------------
create view public.admission_queue as
select s.id as student_id, s.student_no, p.first_name, p.last_name, p.email,
       pr.code as program, s.year_level, s.admission_status, s.admission_remark, s.created_at,
       (select count(*) from public.documents d
         where d.student_id = s.id and d.status = 'verified'
           and d.school_year_id = (select id from public.school_years where is_current)) as docs_verified,
       (select count(*) from public.documents d
         where d.student_id = s.id and d.status = 'pending'
           and d.school_year_id = (select id from public.school_years where is_current)) as docs_pending
from public.students s
join public.profiles p on p.id = s.id
left join public.programs pr on pr.id = s.program_id
where public.is_staff();
