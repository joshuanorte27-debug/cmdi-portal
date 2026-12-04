-- =====================================================================
-- PATCH 06: My Account (change name / phone / email / password)
-- Run AFTER patches 01–05. Safe to run more than once.
-- Tested on Postgres 16 with Supabase auth stand-ins.
-- =====================================================================

-- 1. When Supabase Auth changes a user's email (after they confirm the
--    link), copy it to public.profiles so staff screens show the new one.
create or replace function public.sync_profile_email()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email is distinct from old.email then
    perform set_config('app.via_auth', 'on', true);
    update public.profiles set email = new.email where id = new.id;
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row execute function public.sync_profile_email();

-- 2. Users may edit their own name and phone, but not their email (that must
--    go through the confirmation email), active flag, or department.
create or replace function public.guard_profile_self_edit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.via_auth', true), '') = 'on' then return new; end if;
  if auth.uid() is null or public.is_super_admin() then return new; end if;  -- Supabase Auth itself / super admin
  if new.email is distinct from old.email then
    raise exception 'Change your email from My Account so we can confirm it first';
  end if;
  if new.is_active is distinct from old.is_active or new.department is distinct from old.department then
    raise exception 'Only a super admin can change this';
  end if;
  if coalesce(trim(new.first_name), '') = '' or coalesce(trim(new.last_name), '') = '' then
    raise exception 'First and last name are required';
  end if;
  new.first_name := trim(new.first_name);
  new.last_name  := trim(new.last_name);
  return new;
end $$;

drop trigger if exists profiles_guard_self_edit on public.profiles;
create trigger profiles_guard_self_edit
  before update on public.profiles
  for each row execute function public.guard_profile_self_edit();
