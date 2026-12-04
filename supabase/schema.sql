-- =====================================================================
-- CMDI Student Portal: Supabase schema (Postgres)
-- Run in: Supabase Dashboard > SQL Editor > New query > paste > Run
-- NOTE: written without a Postgres instance to test against. If a
-- statement errors, copy the error message and fix that block only.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1. ENUMS
-- ---------------------------------------------------------------------
create type user_role         as enum ('student', 'teacher', 'staff', 'super_admin');
create type student_status    as enum ('pending', 'active', 'enrolled', 'dropped', 'graduated');
create type doc_status        as enum ('pending', 'verified', 'rejected');
create type enroll_status     as enum ('draft', 'submitted', 'approved', 'rejected', 'cancelled');
create type post_type         as enum ('announcement', 'topic', 'reminder', 'activity');
create type reaction_kind     as enum ('acknowledge', 'like', 'love');
create type report_type       as enum ('bullying', 'lost_item', 'found_item', 'request', 'complaint', 'other');
create type report_status     as enum ('submitted', 'under_review', 'resolved', 'dismissed');
create type signoff_status    as enum ('pending', 'cleared', 'blocked');

-- ---------------------------------------------------------------------
-- 2. PROFILES (one row per auth user)  -- role is NEVER set by the client
-- ---------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  role        user_role not null default 'student',
  first_name  text not null,
  last_name   text not null,
  email       text not null,
  phone       text,
  department  text,                       -- teachers / staff
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

-- Helper functions used by RLS (SECURITY DEFINER avoids recursive policies)
create or replace function public.current_role_name()
returns user_role language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and is_active
$$;

create or replace function public.is_super_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.current_role_name() = 'super_admin', false)
$$;

create or replace function public.is_staff() returns boolean   -- staff or super_admin
language sql stable security definer set search_path = public as $$
  select coalesce(public.current_role_name() in ('staff', 'super_admin'), false)
$$;

create or replace function public.is_teacher() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.current_role_name() = 'teacher', false)
$$;

-- Signup trigger: every public sign-up becomes a STUDENT. Teachers, staff and
-- super admins are promoted only by a super admin (see admin_set_role below).
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, role, first_name, last_name, email, phone)
  values (
    new.id,
    'student',
    coalesce(new.raw_user_meta_data->>'first_name', ''),
    coalesce(new.raw_user_meta_data->>'last_name', ''),
    new.email,
    new.raw_user_meta_data->>'phone'
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Only a super admin can change roles / activate / deactivate accounts
create or replace function public.admin_set_role(target uuid, new_role user_role, new_department text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can change roles'; end if;
  update public.profiles set role = new_role, department = coalesce(new_department, department) where id = target;
end $$;

create or replace function public.admin_set_active(target uuid, active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can do this'; end if;
  if target = auth.uid() then raise exception 'You cannot deactivate yourself'; end if;
  update public.profiles set is_active = active where id = target;
end $$;

-- ---------------------------------------------------------------------
-- 3. ACADEMIC STRUCTURE
-- ---------------------------------------------------------------------
create table public.programs (
  id    serial primary key,
  code  text unique not null,            -- BSIS
  name  text not null
);

create table public.school_years (
  id         serial primary key,
  label      text unique not null,       -- '2026-2027'
  is_current boolean not null default false
);
create unique index one_current_school_year on public.school_years (is_current) where is_current;

create table public.terms (
  id             serial primary key,
  school_year_id int not null references public.school_years(id) on delete cascade,
  name           text not null,          -- 'First Semester'
  enroll_opens   timestamptz,            -- online enrollment window
  enroll_closes  timestamptz,
  is_current     boolean not null default false,
  unique (school_year_id, name)
);
create unique index one_current_term on public.terms (is_current) where is_current;

create table public.courses (            -- catalog (CS101 ...)
  id        serial primary key,
  code      text unique not null,
  title     text not null,
  units     numeric(3,1) not null check (units > 0)
);

-- A course offered in a term, with a teacher, schedule and online class link
create table public.sections (
  id           serial primary key,
  course_id    int not null references public.courses(id),
  term_id      int not null references public.terms(id),
  program_id   int references public.programs(id),
  name         text not null,            -- 'BSIS 1A'
  teacher_id   uuid references public.profiles(id),
  room         text,
  days         text[] not null,          -- {'M','W','F'}
  start_time   time not null,
  end_time     time not null check (end_time > start_time),
  capacity     int not null check (capacity > 0),
  meeting_url  text,                     -- Google Classroom / Meet / Zoom link
  unique (course_id, term_id, name),
  constraint meeting_url_https check (
    meeting_url is null or meeting_url ~* '^https://(classroom\.google\.com|meet\.google\.com|zoom\.us|[a-z0-9-]+\.zoom\.us)/'
  )
);

-- ---------------------------------------------------------------------
-- 4. STUDENTS
-- ---------------------------------------------------------------------
create sequence public.student_no_seq start 1;

create table public.students (
  id             uuid primary key references public.profiles(id) on delete cascade,
  student_no     text unique not null,
  program_id     int references public.programs(id),
  year_level     int not null default 1 check (year_level between 1 and 6),
  status         student_status not null default 'pending',
  privacy_consent_at timestamptz,        -- Data Privacy Act consent
  created_at     timestamptz not null default now()
);

create or replace function public.make_student_no()
returns trigger language plpgsql as $$
begin
  if new.student_no is null or new.student_no = '' then
    new.student_no := to_char(now(), 'YYYY') || '-' || lpad(nextval('public.student_no_seq')::text, 5, '0');
  end if;
  return new;
end $$;
create trigger students_make_no before insert on public.students
  for each row execute function public.make_student_no();

-- Student completes their record after sign-up (program, year, consent)
create or replace function public.complete_student_profile(p_program int, p_year int, p_consent boolean)
returns public.students language plpgsql security definer set search_path = public as $$
declare s public.students;
begin
  if public.current_role_name() <> 'student' then raise exception 'Students only'; end if;
  if not p_consent then raise exception 'Data privacy consent is required'; end if;
  insert into public.students (id, student_no, program_id, year_level, privacy_consent_at)
  values (auth.uid(), '', p_program, p_year, now())
  on conflict (id) do update set program_id = excluded.program_id, year_level = excluded.year_level
  returning * into s;
  return s;
end $$;

-- ---------------------------------------------------------------------
-- 5. REQUIREMENT DOCUMENTS (photos live in Storage bucket 'requirements')
-- ---------------------------------------------------------------------
create table public.requirement_types (
  id    serial primary key,
  code  text unique not null,            -- 'psa', 'form137', 'good_moral', 'diploma'
  label text not null,
  required boolean not null default true
);

create table public.documents (
  id             uuid primary key default gen_random_uuid(),
  student_id     uuid not null references public.students(id) on delete cascade,
  school_year_id int not null references public.school_years(id),
  requirement_id int not null references public.requirement_types(id),
  file_path      text not null,          -- path inside the private bucket
  status         doc_status not null default 'pending',
  remark         text,
  reviewed_by    uuid references public.profiles(id),
  reviewed_at    timestamptz,
  uploaded_at    timestamptz not null default now(),
  unique (student_id, school_year_id, requirement_id)
);

-- ---------------------------------------------------------------------
-- 6. YEARLY ENROLLMENT  (replaces going to school and lining up)
-- ---------------------------------------------------------------------
create table public.enrollments (        -- one per student per term
  id                uuid primary key default gen_random_uuid(),
  student_id        uuid not null references public.students(id) on delete cascade,
  term_id           int not null references public.terms(id),
  status            enroll_status not null default 'draft',
  verification_code text unique not null default encode(gen_random_bytes(9), 'hex'),  -- goes in the QR code
  submitted_at      timestamptz,
  approved_by       uuid references public.profiles(id),
  approved_at       timestamptz,
  unique (student_id, term_id)
);

create table public.enrollment_items (   -- subjects picked by the student
  enrollment_id uuid not null references public.enrollments(id) on delete cascade,
  section_id    int  not null references public.sections(id),
  primary key (enrollment_id, section_id)
);

-- ---------------------------------------------------------------------
-- 7. CLEARANCE (yearly) + REPORTS
-- ---------------------------------------------------------------------
create table public.clearance_offices (  -- who must sign: Library, Guidance, Cashier ...
  id    serial primary key,
  name  text unique not null,
  sort  int not null default 0
);

create table public.clearances (         -- one per student per school year
  id             uuid primary key default gen_random_uuid(),
  student_id     uuid not null references public.students(id) on delete cascade,
  school_year_id int not null references public.school_years(id),
  created_at     timestamptz not null default now(),
  unique (student_id, school_year_id)
);

create table public.clearance_signoffs (
  clearance_id uuid not null references public.clearances(id) on delete cascade,
  office_id    int  not null references public.clearance_offices(id),
  status       signoff_status not null default 'pending',
  remark       text,
  signed_by    uuid references public.profiles(id),
  signed_at    timestamptz,
  primary key (clearance_id, office_id)
);

create table public.reports (
  id                     uuid primary key default gen_random_uuid(),
  reporter_id            uuid not null references public.profiles(id),
  type                   report_type not null,
  title                  text not null check (char_length(title) between 3 and 150),
  details                text not null check (char_length(details) >= 10),
  is_anonymous           boolean not null default false,
  location               text,
  happened_at            timestamptz,
  respondent_student_id  uuid references public.students(id),  -- person being reported (optional)
  school_year_id         int references public.school_years(id),
  status                 report_status not null default 'submitted',
  assigned_to            uuid references public.profiles(id),
  resolution_note        text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

create table public.report_updates (     -- conversation between reporter and the office
  id         uuid primary key default gen_random_uuid(),
  report_id  uuid not null references public.reports(id) on delete cascade,
  author_id  uuid not null references public.profiles(id),
  body       text not null,
  created_at timestamptz not null default now()
);

create table public.report_attachments ( -- photos / evidence in bucket 'report-files'
  id         uuid primary key default gen_random_uuid(),
  report_id  uuid not null references public.reports(id) on delete cascade,
  file_path  text not null
);

-- Staff read reports through this view so anonymous reporters stay hidden.
-- (A view runs with its owner's rights, so the WHERE clause is the access check.)
create view public.reports_staff_view as
select r.id, r.type, r.title, r.details, r.is_anonymous, r.location, r.happened_at,
       r.respondent_student_id, r.school_year_id, r.status, r.assigned_to,
       r.resolution_note, r.created_at, r.updated_at,
       case when r.is_anonymous and not public.is_super_admin() then null else r.reporter_id end as reporter_id
from public.reports r
where public.is_staff();

-- Open reports that name a student block their Guidance/Discipline sign-off
create view public.clearance_blockers as
select r.respondent_student_id as student_id, r.id as report_id, r.type, r.title, r.status
from public.reports r
where r.respondent_student_id is not null
  and r.status in ('submitted', 'under_review')
  and public.is_staff();

-- Staff signs one office for one student
create or replace function public.sign_clearance(p_clearance uuid, p_office int, p_status signoff_status, p_remark text default null)
returns void language plpgsql security definer set search_path = public as $$
declare sid uuid; oname text;
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  select student_id into sid from public.clearances where id = p_clearance;
  select name into oname from public.clearance_offices where id = p_office;
  if p_status = 'cleared' and (oname ilike '%guidance%' or oname ilike '%discipline%') then
    if exists (
      select 1 from public.reports
      where respondent_student_id = sid and status in ('submitted','under_review')
    ) then
      raise exception 'Student has unresolved reports; resolve them before clearing this office';
    end if;
  end if;
  insert into public.clearance_signoffs (clearance_id, office_id, status, remark, signed_by, signed_at)
  values (p_clearance, p_office, p_status, p_remark, auth.uid(), now())
  on conflict (clearance_id, office_id)
  do update set status = excluded.status, remark = excluded.remark, signed_by = excluded.signed_by, signed_at = excluded.signed_at;
end $$;

-- A clearance is complete only when every office is 'cleared'
create or replace function public.is_cleared(p_student uuid, p_school_year int)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.clearances c where c.student_id = p_student and c.school_year_id = p_school_year)
     and not exists (
       select 1 from public.clearance_offices o
       left join public.clearances c on c.student_id = p_student and c.school_year_id = p_school_year
       left join public.clearance_signoffs s on s.clearance_id = c.id and s.office_id = o.id
       where coalesce(s.status, 'pending') <> 'cleared'
     )
$$;

-- ---------------------------------------------------------------------
-- 8. CLASS STREAM, REACTIONS, GRADES, GROUP CHAT, ANNOUNCEMENTS
-- ---------------------------------------------------------------------
create table public.posts (
  id          uuid primary key default gen_random_uuid(),
  section_id  int not null references public.sections(id) on delete cascade,
  author_id   uuid not null references public.profiles(id),
  type        post_type not null default 'announcement',
  title       text not null,
  body        text not null,
  pinned      boolean not null default false,
  due_at      timestamptz,
  created_at  timestamptz not null default now()
);

create table public.comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.posts(id) on delete cascade,
  author_id  uuid not null references public.profiles(id),
  body       text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

create table public.reactions (
  post_id  uuid not null references public.posts(id) on delete cascade,
  user_id  uuid not null references public.profiles(id) on delete cascade,
  kind     reaction_kind not null,
  primary key (post_id, user_id, kind)
);

create table public.grades (
  section_id int  not null references public.sections(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  prelim     numeric(3,2) check (prelim  between 1 and 5),
  midterm    numeric(3,2) check (midterm between 1 and 5),
  final      numeric(3,2) check (final   between 1 and 5),
  released   boolean not null default false,
  primary key (section_id, student_id)
);

-- Group chat per subject section (students enrolled + the teacher)
create table public.chat_messages (
  id         uuid primary key default gen_random_uuid(),
  section_id int  not null references public.sections(id) on delete cascade,
  sender_id  uuid not null references public.profiles(id),
  body       text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index chat_messages_section_idx on public.chat_messages (section_id, created_at desc);

create table public.announcements (      -- school-wide
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid not null references public.profiles(id),
  title      text not null,
  body       text not null,
  important  boolean not null default false,
  program_id int references public.programs(id),   -- null = everyone
  created_at timestamptz not null default now()
);

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  title      text not null,
  body       text,
  link       text,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 9. MEMBERSHIP HELPERS (used by RLS)
-- ---------------------------------------------------------------------
create or replace function public.in_section(p_section int)
returns boolean language sql stable security definer set search_path = public as $$
  select
    exists (select 1 from public.sections s where s.id = p_section and s.teacher_id = auth.uid())
    or public.is_super_admin()
    or exists (
      select 1 from public.enrollment_items i
      join public.enrollments e on e.id = i.enrollment_id
      where i.section_id = p_section and e.student_id = auth.uid() and e.status = 'approved'
    )
$$;

create or replace function public.teaches_section(p_section int)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_super_admin()
      or exists (select 1 from public.sections s where s.id = p_section and s.teacher_id = auth.uid())
$$;

-- ---------------------------------------------------------------------
-- 10. ENROLL RPC: all rules enforced on the server, not the browser
-- ---------------------------------------------------------------------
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
    select s.*, c.units into sec from public.sections s join public.courses c on c.id = s.course_id
    where s.id = v_sid and s.term_id = p_term for update of s;
    if not found then raise exception 'Invalid section'; end if;

    if (select count(*) from public.enrollment_items i join public.enrollments e on e.id = i.enrollment_id
        where i.section_id = sec.id and e.status in ('submitted', 'approved')) >= sec.capacity then
      raise exception 'Section % is full', sec.name;
    end if;

    for other in
      select s2.name, s2.days, s2.start_time, s2.end_time from public.enrollment_items i
      join public.sections s2 on s2.id = i.section_id where i.enrollment_id = v_enroll
    loop
      if sec.days && other.days and sec.start_time < other.end_time and other.start_time < sec.end_time then
        raise exception 'Schedule conflict between % and %', sec.name, other.name;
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

-- Staff approves; student becomes 'enrolled'
create or replace function public.approve_enrollment(p_enrollment uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  update public.enrollments
     set status = case when p_approve then 'approved' else 'rejected' end::enroll_status,
         approved_by = auth.uid(), approved_at = now()
   where id = p_enrollment returning student_id into sid;
  if p_approve then update public.students set status = 'enrolled' where id = sid; end if;
  insert into public.notifications (user_id, title, body, link)
  values (sid, case when p_approve then 'Enrollment approved' else 'Enrollment needs changes' end,
          case when p_approve then 'You are officially enrolled. Your COR is ready.' else 'Please review and resubmit your enrollment.' end,
          '/enrollment');
end $$;

-- ---------------------------------------------------------------------
-- 11. QR VERIFICATION (public, minimal data, safe to call without login)
-- The QR code encodes:  https://YOUR-SITE/verify/<verification_code>
-- ---------------------------------------------------------------------
create or replace function public.verify_registration(p_code text)
returns table (valid boolean, student_name text, student_no text, program text, school_year text, term text, status text, units numeric)
language sql stable security definer set search_path = public as $$
  select true,
         p.first_name || ' ' || left(p.last_name, 1) || '.',
         s.student_no, pr.code, sy.label, t.name, e.status::text,
         (select coalesce(sum(c.units), 0) from public.enrollment_items i
            join public.sections se on se.id = i.section_id
            join public.courses c on c.id = se.course_id where i.enrollment_id = e.id)
  from public.enrollments e
  join public.students s on s.id = e.student_id
  join public.profiles p on p.id = s.id
  left join public.programs pr on pr.id = s.program_id
  join public.terms t on t.id = e.term_id
  join public.school_years sy on sy.id = t.school_year_id
  where e.verification_code = p_code and e.status = 'approved'
$$;
grant execute on function public.verify_registration(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 12. ROW LEVEL SECURITY
-- ---------------------------------------------------------------------
alter table public.profiles            enable row level security;
alter table public.programs            enable row level security;
alter table public.school_years        enable row level security;
alter table public.terms               enable row level security;
alter table public.courses             enable row level security;
alter table public.sections            enable row level security;
alter table public.students            enable row level security;
alter table public.requirement_types   enable row level security;
alter table public.documents           enable row level security;
alter table public.enrollments         enable row level security;
alter table public.enrollment_items    enable row level security;
alter table public.clearance_offices   enable row level security;
alter table public.clearances          enable row level security;
alter table public.clearance_signoffs  enable row level security;
alter table public.reports             enable row level security;
alter table public.report_updates      enable row level security;
alter table public.report_attachments  enable row level security;
alter table public.posts               enable row level security;
alter table public.comments            enable row level security;
alter table public.reactions           enable row level security;
alter table public.grades              enable row level security;
alter table public.chat_messages       enable row level security;
alter table public.announcements       enable row level security;
alter table public.notifications       enable row level security;

-- profiles: see yourself; staff/admin see everyone; classmates see names (via classmates view below)
create policy profiles_self_read   on public.profiles for select using (id = auth.uid() or public.is_staff());
create policy profiles_self_update on public.profiles for update using (id = auth.uid())
  with check (id = auth.uid() and role = public.current_role_name());  -- cannot change own role
create policy profiles_admin_all   on public.profiles for all using (public.is_super_admin()) with check (public.is_super_admin());

-- reference data: any signed-in user reads, staff writes
do $$ declare t text; begin
  foreach t in array array['programs','school_years','terms','courses','sections','requirement_types','clearance_offices'] loop
    execute format('create policy %I_read on public.%I for select using (auth.uid() is not null)', t, t);
    execute format('create policy %I_write on public.%I for all using (public.is_staff()) with check (public.is_staff())', t, t);
  end loop;
end $$;
-- teachers may update the online class link of their own sections
create policy sections_teacher_update on public.sections for update
  using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

-- students
create policy students_own_read   on public.students for select using (id = auth.uid() or public.is_staff());
create policy students_staff_write on public.students for all using (public.is_staff()) with check (public.is_staff());

-- documents
create policy documents_own_read   on public.documents for select using (student_id = auth.uid() or public.is_staff());
create policy documents_own_insert on public.documents for insert with check (student_id = auth.uid() and status = 'pending');
create policy documents_own_replace on public.documents for update
  using (student_id = auth.uid() and status = 'rejected') with check (student_id = auth.uid() and status = 'pending');
create policy documents_staff_review on public.documents for update using (public.is_staff()) with check (public.is_staff());

-- enrollments (writes go through submit_enrollment / approve_enrollment)
create policy enrollments_read  on public.enrollments for select using (student_id = auth.uid() or public.is_staff());
create policy enrollment_items_read on public.enrollment_items for select using (
  exists (select 1 from public.enrollments e where e.id = enrollment_id and (e.student_id = auth.uid() or public.is_staff())));

-- clearances
create policy clearances_read   on public.clearances for select using (student_id = auth.uid() or public.is_staff());
create policy clearances_create on public.clearances for insert with check (student_id = auth.uid());
create policy signoffs_read     on public.clearance_signoffs for select using (
  exists (select 1 from public.clearances c where c.id = clearance_id and (c.student_id = auth.uid() or public.is_staff())));

-- reports: reporters see their own; staff use reports_staff_view; super admin sees all
create policy reports_own_read   on public.reports for select using (reporter_id = auth.uid() or public.is_super_admin());
create policy reports_own_insert on public.reports for insert with check (reporter_id = auth.uid() and status = 'submitted');
create policy reports_staff_update on public.reports for update using (public.is_staff()) with check (public.is_staff());
create policy report_updates_read on public.report_updates for select using (
  exists (select 1 from public.reports r where r.id = report_id and (r.reporter_id = auth.uid() or public.is_staff())));
create policy report_updates_insert on public.report_updates for insert with check (
  author_id = auth.uid() and exists (select 1 from public.reports r where r.id = report_id and (r.reporter_id = auth.uid() or public.is_staff())));
create policy report_files_read on public.report_attachments for select using (
  exists (select 1 from public.reports r where r.id = report_id and (r.reporter_id = auth.uid() or public.is_staff())));
create policy report_files_insert on public.report_attachments for insert with check (
  exists (select 1 from public.reports r where r.id = report_id and r.reporter_id = auth.uid()));

-- class stream: only people in the section
create policy posts_read   on public.posts for select using (public.in_section(section_id));
create policy posts_write  on public.posts for all using (public.teaches_section(section_id)) with check (public.teaches_section(section_id) and author_id = auth.uid());
create policy comments_read   on public.comments for select using (exists (select 1 from public.posts p where p.id = post_id and public.in_section(p.section_id)));
create policy comments_insert on public.comments for insert with check (author_id = auth.uid() and exists (select 1 from public.posts p where p.id = post_id and public.in_section(p.section_id)));
create policy comments_delete on public.comments for delete using (author_id = auth.uid() or public.is_super_admin());
create policy reactions_read  on public.reactions for select using (exists (select 1 from public.posts p where p.id = post_id and public.in_section(p.section_id)));
create policy reactions_own   on public.reactions for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- grades: a student sees only their own RELEASED grades; teacher edits own sections
create policy grades_student_read on public.grades for select using (
  (student_id = auth.uid() and released) or public.teaches_section(section_id) or public.is_staff());
create policy grades_teacher_write on public.grades for all
  using (public.teaches_section(section_id)) with check (public.teaches_section(section_id));

-- group chat per subject
create policy chat_read   on public.chat_messages for select using (public.in_section(section_id));
create policy chat_insert on public.chat_messages for insert with check (sender_id = auth.uid() and public.in_section(section_id));
create policy chat_delete on public.chat_messages for delete using (sender_id = auth.uid() or public.teaches_section(section_id));

-- announcements & notifications
create policy announcements_read  on public.announcements for select using (auth.uid() is not null);
create policy announcements_write on public.announcements for all using (public.is_staff()) with check (public.is_staff() and author_id = auth.uid());
create policy notifications_own   on public.notifications for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Classmates list without exposing emails/phones: names and student numbers only
create view public.classmates as
select i.section_id, st.id as student_id, st.student_no, p.first_name, p.last_name
from public.enrollment_items i
join public.enrollments e on e.id = i.enrollment_id and e.status = 'approved'
join public.students st on st.id = e.student_id
join public.profiles p on p.id = st.id
where public.in_section(i.section_id);

-- ---------------------------------------------------------------------
-- 13. REALTIME + STORAGE
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table public.chat_messages, public.comments, public.notifications;

insert into storage.buckets (id, name, public) values
  ('requirements', 'requirements', false),
  ('report-files', 'report-files', false)
on conflict (id) do nothing;

-- Files are stored under  <user-id>/<filename>  so the first folder is the owner
create policy req_files_owner on storage.objects for all
  using (bucket_id = 'requirements' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_staff()))
  with check (bucket_id = 'requirements' and (storage.foldername(name))[1] = auth.uid()::text);
create policy report_files_owner on storage.objects for all
  using (bucket_id = 'report-files' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_staff()))
  with check (bucket_id = 'report-files' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------------
-- 14. SEED DATA (edit as needed)
-- ---------------------------------------------------------------------
insert into public.programs (code, name) values
  ('BSIS', 'BS Information Systems'), ('BSAIS', 'BS Accounting Information Systems'),
  ('CRIM', 'Criminology'), ('TM', 'Tourism Management'), ('ENTREP', 'Entrepreneurship');

insert into public.school_years (label, is_current) values ('2026-2027', true);
insert into public.terms (school_year_id, name, enroll_opens, enroll_closes, is_current)
  values (1, 'First Semester', now(), now() + interval '60 days', true);

insert into public.requirement_types (code, label) values
  ('psa', 'PSA Birth Certificate'), ('form137', 'Form 137'),
  ('good_moral', 'Good Moral Certificate'), ('diploma', 'Senior High School Diploma');

insert into public.clearance_offices (name, sort) values
  ('Library', 1), ('Guidance / Discipline', 2), ('Property Custodian', 3), ('Cashier', 4), ('Registrar', 5);

insert into public.courses (code, title, units) values
  ('CS101','Introduction to Computing',3), ('MATH101','College Algebra',3),
  ('ENG101','English Communication',3), ('CS201','Data Structures & Algorithms',3),
  ('PE101','Physical Education',2), ('HUM101','Humanities & Arts',3);

-- FIRST SUPER ADMIN: sign up normally on the site, then run this once with your email:
--   update public.profiles set role = 'super_admin' where email = 'you@example.com';
