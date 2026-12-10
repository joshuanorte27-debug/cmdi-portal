-- =====================================================================
-- PATCH 08: Audit trail on the dashboard, scheduled announcements with an
-- image, editable reports (Update 8)
-- Run AFTER patches 01–07, in the Supabase SQL Editor. Safe to run more than once.
-- =====================================================================

-- ---------------------------------------------------------------------
-- A. AUDIT TRAIL
-- ---------------------------------------------------------------------
-- Staff (not only the super admin) can now read the log, so it can be shown
-- at the bottom of the staff dashboard. Nobody can write to it directly.
drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log for select using (public.is_staff());

-- Log with the actor's name, for the dashboard
create or replace view public.audit_trail as
select a.id, a.action, a.target_table, a.target_id, a.detail, a.created_at, a.actor_id,
       coalesce(nullif(trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''), p.email, 'System') as actor_name,
       p.role::text as actor_role
from public.audit_log a
left join public.profiles p on p.id = a.actor_id
where public.is_staff();
grant select on public.audit_trail to authenticated;

-- One trigger function records changes on the tables below
create or replace function public.audit_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_action text; v_target text; v_detail jsonb := '{}'::jsonb;
begin
  if tg_table_name = 'announcements' then
    if tg_op = 'DELETE' then
      v_action := 'announcement_deleted'; v_target := old.id::text; v_detail := jsonb_build_object('title', old.title);
    elsif tg_op = 'INSERT' then
      v_action := case when new.starts_at > now() then 'announcement_scheduled' else 'announcement_published' end;
      v_target := new.id::text;
      v_detail := jsonb_build_object('title', new.title, 'starts_at', new.starts_at, 'ends_at', new.ends_at);
    else
      v_action := 'announcement_edited'; v_target := new.id::text;
      v_detail := jsonb_build_object('title', new.title, 'starts_at', new.starts_at, 'ends_at', new.ends_at);
    end if;

  elsif tg_table_name = 'reports' then
    if new.status is distinct from old.status then
      v_action := 'report_' || new.status::text;
      v_detail := jsonb_build_object('title', new.title, 'from', old.status, 'to', new.status);
    elsif new.title is distinct from old.title or new.details is distinct from old.details
       or new.type is distinct from old.type or new.location is distinct from old.location
       or new.happened_at is distinct from old.happened_at then
      v_action := 'report_edited';
      v_detail := jsonb_build_object('title', new.title);
    else
      return new;   -- assignment or note only: not logged
    end if;
    v_target := new.id::text;

  elsif tg_table_name = 'clearance_signoffs' then
    if tg_op = 'UPDATE' and new.status is not distinct from old.status and new.remark is not distinct from old.remark then
      return new;
    end if;
    v_action := 'clearance_' || new.status::text;
    v_target := new.clearance_id::text;
    v_detail := jsonb_build_object('office', (select name from public.clearance_offices where id = new.office_id),
                                   'student', (select trim(p.first_name || ' ' || p.last_name)
                                               from public.clearances c join public.profiles p on p.id = c.student_id
                                               where c.id = new.clearance_id),
                                   'remark', new.remark);

  elsif tg_table_name = 'profiles' then
    if new.role is distinct from old.role then
      v_action := 'role_changed';
      v_detail := jsonb_build_object('name', trim(new.first_name || ' ' || new.last_name), 'from', old.role, 'to', new.role);
    elsif new.is_active is distinct from old.is_active then
      v_action := case when new.is_active then 'account_activated' else 'account_deactivated' end;
      v_detail := jsonb_build_object('name', trim(new.first_name || ' ' || new.last_name));
    else
      return new;
    end if;
    v_target := new.id::text;

  elsif tg_table_name = 'sections' then
    if tg_op = 'DELETE' then
      v_action := 'section_deleted'; v_target := old.id::text;
      v_detail := jsonb_build_object('section', (select code from public.courses where id = old.course_id) || ' ' || old.name);
    else
      v_action := case when tg_op = 'INSERT' then 'section_created' else 'section_updated' end;
      v_target := new.id::text;
      v_detail := jsonb_build_object('section', (select code from public.courses where id = new.course_id) || ' ' || new.name, 'capacity', new.capacity);
    end if;
  else
    return coalesce(new, old);
  end if;

  insert into public.audit_log (actor_id, action, target_table, target_id, detail)
  values (auth.uid(), v_action, tg_table_name, v_target, v_detail);
  return coalesce(new, old);
end $$;

drop trigger if exists audit_announcements on public.announcements;
create trigger audit_announcements after insert or update or delete on public.announcements
  for each row execute function public.audit_change();
drop trigger if exists audit_reports on public.reports;
create trigger audit_reports after update on public.reports
  for each row execute function public.audit_change();
drop trigger if exists audit_signoffs on public.clearance_signoffs;
create trigger audit_signoffs after insert or update on public.clearance_signoffs
  for each row execute function public.audit_change();
drop trigger if exists audit_profiles on public.profiles;
create trigger audit_profiles after update on public.profiles
  for each row execute function public.audit_change();
drop trigger if exists audit_sections on public.sections;
create trigger audit_sections after insert or update or delete on public.sections
  for each row execute function public.audit_change();

-- ---------------------------------------------------------------------
-- B. SCHEDULED ANNOUNCEMENTS WITH AN IMAGE
-- ---------------------------------------------------------------------
alter table public.announcements
  add column if not exists starts_at  timestamptz not null default now(),
  add column if not exists ends_at    timestamptz,
  add column if not exists image_path text,
  add column if not exists updated_at timestamptz;

do $$ begin
  alter table public.announcements add constraint announcements_window check (ends_at is null or ends_at > starts_at);
exception when duplicate_object then null; end $$;

-- No start date in the past (a few minutes of slack for a slow connection)
create or replace function public.check_announcement_schedule()
returns trigger language plpgsql set search_path = public as $$
begin
  if (tg_op = 'INSERT' or new.starts_at is distinct from old.starts_at)
     and new.starts_at < now() - interval '5 minutes' then
    raise exception 'The start date and time cannot be in the past';
  end if;
  if new.ends_at is not null and new.ends_at <= new.starts_at then
    raise exception 'The end date and time must be after the start';
  end if;
  if new.ends_at is not null and (tg_op = 'INSERT' or new.ends_at is distinct from old.ends_at) and new.ends_at <= now() then
    raise exception 'The end date and time cannot be in the past';
  end if;
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;
drop trigger if exists announcement_schedule on public.announcements;
create trigger announcement_schedule before insert or update on public.announcements
  for each row execute function public.check_announcement_schedule();

-- Students and teachers see an announcement only while it is live; staff see all
drop policy if exists announcements_read on public.announcements;
create policy announcements_read on public.announcements for select using (
  public.is_staff()
  or (auth.uid() is not null and starts_at <= now() and (ends_at is null or ends_at > now())));

-- Notifications dated in the future stay hidden until that time, so a scheduled
-- announcement notifies students when it goes live, not when it is written.
drop policy if exists notifications_own    on public.notifications;
drop policy if exists notifications_read   on public.notifications;
drop policy if exists notifications_update on public.notifications;
drop policy if exists notifications_delete on public.notifications;
drop policy if exists notifications_insert on public.notifications;
create policy notifications_read   on public.notifications for select using (user_id = auth.uid() and created_at <= now());
create policy notifications_update on public.notifications for update using (user_id = auth.uid() and created_at <= now()) with check (user_id = auth.uid());
create policy notifications_delete on public.notifications for delete using (user_id = auth.uid() and created_at <= now());
create policy notifications_insert on public.notifications for insert with check (user_id = auth.uid());

create or replace function public.announcement_notice_title(p_important boolean, p_title text)
returns text language sql immutable as $$
  select case when p_important then 'Important: ' else 'Announcement: ' end || p_title
$$;

create or replace function public.notify_announcement()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (user_id, title, body, link, created_at)
  select s.id, public.announcement_notice_title(new.important, new.title), left(new.body, 140), '/announcements',
         greatest(new.starts_at, now())
  from public.students s join public.profiles p on p.id = s.id and p.is_active
  where new.program_id is null or s.program_id = new.program_id;
  return new;
end $$;

-- Editing or deleting an announcement that is not live yet replaces its pending notifications
create or replace function public.reschedule_announcement_notices()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.starts_at > now() then
    delete from public.notifications
     where link = '/announcements' and created_at = old.starts_at
       and title = public.announcement_notice_title(old.important, old.title);
    if tg_op = 'UPDATE' then
      insert into public.notifications (user_id, title, body, link, created_at)
      select s.id, public.announcement_notice_title(new.important, new.title), left(new.body, 140), '/announcements',
             greatest(new.starts_at, now())
      from public.students s join public.profiles p on p.id = s.id and p.is_active
      where new.program_id is null or s.program_id = new.program_id;
    end if;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists announcement_reschedule on public.announcements;
create trigger announcement_reschedule after update or delete on public.announcements
  for each row execute function public.reschedule_announcement_notices();

-- Image bucket: anyone signed in can view, only staff can upload or remove
insert into storage.buckets (id, name, public) values ('announcement-images', 'announcement-images', true)
on conflict (id) do update set public = true;
drop policy if exists announcement_images_read   on storage.objects;
drop policy if exists announcement_images_insert on storage.objects;
drop policy if exists announcement_images_delete on storage.objects;
create policy announcement_images_read   on storage.objects for select using (bucket_id = 'announcement-images');
create policy announcement_images_insert on storage.objects for insert with check (bucket_id = 'announcement-images' and public.is_staff());
create policy announcement_images_delete on storage.objects for delete using (bucket_id = 'announcement-images' and public.is_staff());

-- ---------------------------------------------------------------------
-- C. EDITABLE REPORTS
-- ---------------------------------------------------------------------
alter table public.reports add column if not exists edited_at timestamptz;

-- The person who filed a report can correct it while it is still open
create or replace function public.edit_my_report(
  p_report uuid, p_title text, p_details text, p_location text default null, p_happened_at timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select reporter_id, status, assigned_to, title into r from public.reports where id = p_report;
  if not found or r.reporter_id <> auth.uid() then raise exception 'Report not found'; end if;
  if r.status not in ('submitted', 'under_review') then
    raise exception 'This report is already closed and can no longer be edited';
  end if;
  if char_length(trim(coalesce(p_title, ''))) < 3 then raise exception 'Give your report a short title (at least 3 characters)'; end if;
  if char_length(trim(coalesce(p_details, ''))) < 10 then raise exception 'Please describe what happened in at least 10 characters'; end if;
  update public.reports
     set title = trim(p_title), details = trim(p_details), location = nullif(trim(p_location), ''),
         happened_at = p_happened_at, edited_at = now(), updated_at = now()
   where id = p_report;
  if r.assigned_to is not null then
    insert into public.notifications (user_id, title, body, link)
    values (r.assigned_to, 'Reporter edited a report', trim(p_title), '/reports');
  end if;
end $$;

-- Staff can correct the type and title (for example, a complaint that is really bullying)
create or replace function public.staff_edit_report(p_report uuid, p_type report_type, p_title text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  if char_length(trim(coalesce(p_title, ''))) < 3 then raise exception 'The title needs at least 3 characters'; end if;
  update public.reports set type = p_type, title = trim(p_title), edited_at = now(), updated_at = now() where id = p_report;
  if not found then raise exception 'Report not found'; end if;
end $$;

grant execute on function public.edit_my_report(uuid, text, text, text, timestamptz) to authenticated;
grant execute on function public.staff_edit_report(uuid, report_type, text) to authenticated;

-- Staff view gains edited_at (added at the end so the view can be replaced in place)
create or replace view public.reports_staff_view as
select r.id, r.type, r.title, r.details, r.is_anonymous, r.location, r.happened_at,
       r.respondent_student_id, r.school_year_id, r.status, r.assigned_to,
       r.resolution_note, r.created_at, r.updated_at,
       case when r.is_anonymous and not public.is_super_admin() then null else r.reporter_id end as reporter_id,
       r.edited_at
from public.reports r
where public.is_staff();
