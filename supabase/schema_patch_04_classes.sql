-- =====================================================================
-- PATCH 04: Class workspace (Step 5) — stream, group chat, grades
-- Run AFTER patches 01–03. Safe to run more than once.
-- Tested on Postgres 16 with Supabase auth/storage stand-ins.
-- =====================================================================

-- 1. People in a class (teacher + officially enrolled students), names only.
--    Students can't read other profiles directly, so posts/comments/chat use
--    this view to show who wrote what. Only members of the class see rows.
create or replace view public.section_people as
select s.id as section_id, s.teacher_id as user_id, 'teacher'::text as kind,
       p.first_name, p.last_name, null::text as student_no
from public.sections s
join public.profiles p on p.id = s.teacher_id
where s.teacher_id is not null and public.in_section(s.id)
union all
select i.section_id, e.student_id, 'student'::text,
       p.first_name, p.last_name, st.student_no
from public.enrollment_items i
join public.enrollments e on e.id = i.enrollment_id and e.status = 'approved'
join public.students st   on st.id = e.student_id
join public.profiles p    on p.id = st.id
where public.in_section(i.section_id);

-- 2. Classes a teacher handles (super admin sees all), with the online class link.
create or replace view public.my_classes as
select sc.*, s.meeting_url
from public.section_catalog sc
join public.sections s on s.id = sc.id
where s.teacher_id = auth.uid() or public.is_super_admin();

-- 3. Online class link for members of the class only
create or replace function public.class_meeting_url(p_section int)
returns text language sql stable security definer set search_path = public as $$
  select meeting_url from public.sections where id = p_section and public.in_section(p_section)
$$;

grant select on public.section_people, public.my_classes to authenticated;
grant execute on function public.class_meeting_url(int) to authenticated;

-- 4. Teachers can remove comments in their own classes (moderation)
drop policy if exists comments_teacher_delete on public.comments;
create policy comments_teacher_delete on public.comments for delete
  using (exists (select 1 from public.posts p where p.id = post_id and public.teaches_section(p.section_id)));

-- 5. Reactions only on posts you can see
drop policy if exists reactions_own on public.reactions;
create policy reactions_own on public.reactions for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and exists (select 1 from public.posts p where p.id = post_id and public.in_section(p.section_id)));

-- 6. Grades: only for students officially enrolled in that class
create or replace function public.grade_student_enrolled()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.enrollment_items i join public.enrollments e on e.id = i.enrollment_id
    where i.section_id = new.section_id and e.student_id = new.student_id and e.status = 'approved'
  ) then
    raise exception 'This student is not enrolled in this class';
  end if;
  return new;
end $$;

drop trigger if exists grades_enrolled_only on public.grades;
create trigger grades_enrolled_only before insert or update on public.grades
  for each row execute function public.grade_student_enrolled();

-- 7. Realtime for posts too (chat, comments and notifications were added in schema.sql)
do $$ begin
  alter publication supabase_realtime add table public.posts;
exception when duplicate_object then null;
end $$;
