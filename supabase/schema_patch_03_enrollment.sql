-- =====================================================================
-- PATCH 03: Online enrollment (Step 4)
-- Run AFTER schema.sql, patch 01 and patch 02.
-- Tested on Postgres 16 with Supabase auth/storage stand-ins.
--
-- Adds:
--   * enrollments.review_remark       why staff sent an enrollment back
--   * view section_catalog            classes students can pick (teacher name, slots taken)
--   * view enrollment_queue           staff list of submitted enrollments
--   * approve_enrollment()            same rules as patch 01, now also saves the remark
--   * staff_save_section()            create/edit a class section with checks
--   * sample sections for the current term (safe to delete)
-- =====================================================================

-- 1. Remark on enrollments -------------------------------------------------
alter table public.enrollments add column if not exists review_remark text;

-- 2. Class catalog for students (students cannot read teacher profiles or
--    other students' enrollments directly, so this view exposes only what
--    the enrollment page needs). Views run with the owner's rights.
create or replace view public.section_catalog as
select s.id,
       s.term_id,
       s.program_id,
       pr.code                                   as program_code,
       s.name                                    as section_name,
       c.id                                      as course_id,
       c.code                                    as course_code,
       c.title                                   as course_title,
       c.units,
       s.teacher_id,
       coalesce(nullif(trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''), 'TBA') as teacher_name,
       s.room,
       s.days,
       s.start_time,
       s.end_time,
       s.capacity,
       (select count(*) from public.enrollment_items i
          join public.enrollments e on e.id = i.enrollment_id
         where i.section_id = s.id and e.status in ('submitted', 'approved'))::int as taken
from public.sections s
join public.courses c        on c.id = s.course_id
left join public.profiles p  on p.id = s.teacher_id
left join public.programs pr on pr.id = s.program_id
where auth.uid() is not null;

-- 3. Staff queue of enrollments -------------------------------------------
create or replace view public.enrollment_queue as
select e.id                as enrollment_id,
       e.student_id,
       st.student_no,
       p.first_name,
       p.last_name,
       p.email,
       pr.code             as program,
       st.year_level,
       e.term_id,
       t.name              as term_name,
       e.status,
       e.submitted_at,
       e.approved_at,
       e.review_remark,
       e.verification_code,
       (select coalesce(sum(c.units), 0) from public.enrollment_items i
          join public.sections s on s.id = i.section_id
          join public.courses c  on c.id = s.course_id
         where i.enrollment_id = e.id)            as units,
       (select count(*) from public.enrollment_items i where i.enrollment_id = e.id)::int as subjects
from public.enrollments e
join public.students st     on st.id = e.student_id
join public.profiles p      on p.id = st.id
left join public.programs pr on pr.id = st.program_id
join public.terms t         on t.id = e.term_id
where public.is_staff();

grant select on public.section_catalog, public.enrollment_queue to authenticated;

-- 4. Enrollment approval (same as patch 01 + saves the remark) -------------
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
         approved_by = auth.uid(), approved_at = now(), review_remark = p_remark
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

-- 5. Staff create / edit a section ----------------------------------------
create or replace function public.staff_save_section(
  p_id int, p_course int, p_term int, p_program int, p_name text, p_teacher uuid,
  p_room text, p_days text[], p_start time, p_end time, p_capacity int, p_meeting_url text default null)
returns int language plpgsql security definer set search_path = public as $$
declare v_id int; v_taken int;
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Section name is required'; end if;
  if p_days is null or array_length(p_days, 1) is null then raise exception 'Pick at least one class day'; end if;
  if p_end <= p_start then raise exception 'End time must be after start time'; end if;
  if p_teacher is not null and not exists (
    select 1 from public.profiles where id = p_teacher and role in ('teacher', 'staff', 'super_admin') and is_active) then
    raise exception 'The selected teacher is not an active teacher account';
  end if;

  if p_id is null then
    insert into public.sections (course_id, term_id, program_id, name, teacher_id, room, days, start_time, end_time, capacity, meeting_url)
    values (p_course, p_term, p_program, trim(p_name), p_teacher, nullif(trim(p_room), ''), p_days, p_start, p_end, p_capacity, nullif(trim(p_meeting_url), ''))
    returning id into v_id;
  else
    select count(*) into v_taken from public.enrollment_items i join public.enrollments e on e.id = i.enrollment_id
     where i.section_id = p_id and e.status in ('submitted', 'approved');
    if p_capacity < v_taken then raise exception 'Capacity cannot be lower than the % students already enrolled', v_taken; end if;
    update public.sections
       set course_id = p_course, term_id = p_term, program_id = p_program, name = trim(p_name), teacher_id = p_teacher,
           room = nullif(trim(p_room), ''), days = p_days, start_time = p_start, end_time = p_end,
           capacity = p_capacity, meeting_url = nullif(trim(p_meeting_url), '')
     where id = p_id
    returning id into v_id;
    if v_id is null then raise exception 'Section not found'; end if;
  end if;
  return v_id;
end $$;

grant execute on function public.staff_save_section(int, int, int, int, text, uuid, text, text[], time, time, int, text) to authenticated;
grant execute on function public.approve_enrollment(uuid, boolean, text, boolean) to authenticated;

-- 5b. Clearer enrollment error messages (names the subjects, not the section) --
create or replace function public.submit_enrollment(p_term int, p_sections int[])
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_enroll uuid; v_units numeric := 0; v_year int; v_prev int; v_sid int; t record; sec record; other record;
begin
  if public.current_role_name() <> 'student' then raise exception 'Students only'; end if;

  select * into t from public.terms where id = p_term;
  if t is null then raise exception 'Unknown term'; end if;
  if t.enroll_opens is not null and now() < t.enroll_opens then raise exception 'Enrollment has not opened yet'; end if;
  if t.enroll_closes is not null and now() > t.enroll_closes then raise exception 'Enrollment is closed'; end if;
  v_year := t.school_year_id;

  -- required documents must be verified for this school year
  if exists (
    select 1 from public.requirement_types rt
    where rt.required and not exists (
      select 1 from public.documents d
      where d.student_id = auth.uid() and d.school_year_id = v_year
        and d.requirement_id = rt.id and d.status = 'verified')
  ) then raise exception 'All required documents must be verified first'; end if;

  -- previous year's clearance must be complete (if the student had one)
  select id into v_prev from public.school_years where id < v_year order by id desc limit 1;
  if v_prev is not null
     and exists (select 1 from public.clearances where student_id = auth.uid() and school_year_id = v_prev)
     and not public.is_cleared(auth.uid(), v_prev) then
    raise exception 'Complete last school year''s clearance before enrolling';
  end if;

  -- create or reuse a draft
  insert into public.enrollments (student_id, term_id, status)
  values (auth.uid(), p_term, 'draft')
  on conflict (student_id, term_id) do update set status = 'draft'
  where public.enrollments.status in ('draft', 'rejected')
  returning id into v_enroll;
  if v_enroll is null then raise exception 'Enrollment already submitted for this term'; end if;
  delete from public.enrollment_items where enrollment_id = v_enroll;

  foreach v_sid in array p_sections loop
    -- lock the row so two students cannot take the last slot at the same time
    select s.*, c.units, c.code as course_code into sec from public.sections s join public.courses c on c.id = s.course_id
    where s.id = v_sid and s.term_id = p_term for update of s;
    if not found then raise exception 'One of the selected classes is not offered this term'; end if;
    if exists (select 1 from public.enrollment_items i join public.sections s3 on s3.id = i.section_id
               where i.enrollment_id = v_enroll and s3.course_id = sec.course_id) then
      raise exception 'You picked % twice. Choose only one section per subject', sec.course_code;
    end if;

    if (select count(*) from public.enrollment_items i join public.enrollments e on e.id = i.enrollment_id
        where i.section_id = sec.id and e.status in ('submitted', 'approved')) >= sec.capacity then
      raise exception '% (%) is full', sec.course_code, sec.name;
    end if;

    for other in
      select c2.code as course_code, s2.days, s2.start_time, s2.end_time from public.enrollment_items i
      join public.sections s2 on s2.id = i.section_id join public.courses c2 on c2.id = s2.course_id
      where i.enrollment_id = v_enroll
    loop
      if sec.days && other.days and sec.start_time < other.end_time and other.start_time < sec.end_time then
        raise exception 'Schedule conflict: % and % meet at the same time', sec.course_code, other.course_code;
      end if;
    end loop;

    v_units := v_units + sec.units;
    if v_units > 24 then raise exception 'Maximum load is 24 units'; end if;
    insert into public.enrollment_items (enrollment_id, section_id) values (v_enroll, sec.id);
  end loop;

  if v_units = 0 then raise exception 'Pick at least one subject'; end if;
  update public.enrollments set status = 'submitted', submitted_at = now() where id = v_enroll;
  return v_enroll;
end $$;

-- 6. Sample sections for the current term (edit or delete as you like) -----
insert into public.sections (course_id, term_id, program_id, name, room, days, start_time, end_time, capacity)
select c.id, t.id, p.id, x.section, x.room, x.days, x.start_t, x.end_t, x.cap
from (values
  ('CS101',   'BSIS 1A', 'Lab 1',   array['M','W','F'], time '07:30', time '08:30', 40),
  ('MATH101', 'BSIS 1A', 'Rm 204',  array['M','W','F'], time '09:00', time '10:00', 40),
  ('ENG101',  'BSIS 1A', 'Rm 105',  array['T','TH'],    time '08:00', time '09:30', 40),
  ('HUM101',  'BSIS 1A', 'Rm 301',  array['T','TH'],    time '10:00', time '11:30', 40),
  ('PE101',   'BSIS 1A', 'Gym',     array['S'],         time '08:00', time '10:00', 50),
  ('CS201',   'BSIS 2A', 'Lab 2',   array['M','W','F'], time '07:30', time '09:00', 35)
) as x(course, section, room, days, start_t, end_t, cap)
join public.courses c on c.code = x.course
join public.terms t on t.is_current
join public.programs p on p.code = 'BSIS'
on conflict (course_id, term_id, name) do nothing;
