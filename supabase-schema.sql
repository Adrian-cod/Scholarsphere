-- ============================================================
-- ScholarSphere — Supabase Database Setup & Security Rules
-- Paste this whole script into Supabase -> SQL Editor -> Run
-- Safe to run more than once (idempotent).
-- ============================================================

create extension if not exists pgcrypto;

-- 1) Website Settings (single row id = 1)
create table if not exists public.settings (
  id integer primary key default 1 check (id = 1),
  tutorial_limit integer not null default 5 check (tutorial_limit >= 1 and tutorial_limit <= 100),
  manual_sold_out boolean not null default false,
  spots_offset integer not null default 0 check (spots_offset >= 0 and spots_offset <= 100),
  updated_at timestamptz not null default now()
);

insert into public.settings (id, tutorial_limit, manual_sold_out, spots_offset)
values (1, 5, false, 0)
on conflict (id) do nothing;

-- 2) Registered Students
create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  gender text not null default '' check (gender in ('', 'Male', 'Female')),
  level text not null default '100',
  subjects text not null default '',
  ebook_key text not null default '',
  email text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_students_created_at on public.students (created_at desc);

-- 3) Paid Orders
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  ref text not null,
  student_id uuid references public.students(id) on delete set null,
  student_name text not null,
  gender text not null default '',
  email text not null,
  offer_id text not null,
  offer_title text not null,
  offer_type text not null default 'ebook',
  amount integer not null default 0,
  tutorial_slots integer not null default 0,
  drive_shared boolean not null default false,
  notes text not null default '',
  status text not null default 'paid' check (status in ('paid', 'cancelled')),
  created_at timestamptz not null default now()
);

create index if not exists idx_orders_created_at on public.orders (created_at desc);

-- 4) Manager Notifications
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  message text not null default '',
  type text not null default 'info',
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_created_at on public.notifications (created_at desc);

-- ============================================================
-- Row-Level Security (RLS)
-- Public students CANNOT read students, orders, notifications, or settings.
-- Only the authenticated manager user can read/write tables directly.
-- ============================================================

alter table public.settings enable row level security;
alter table public.students enable row level security;
alter table public.orders enable row level security;
alter table public.notifications enable row level security;

-- Revoke broad public table access first
revoke all on table public.settings from anon;
revoke all on table public.students from anon;
revoke all on table public.orders from anon;
revoke all on table public.notifications from anon;

-- Grant table access to authenticated manager role
grant select, insert, update, delete on table public.settings to authenticated;
grant select, insert, update, delete on table public.students to authenticated;
grant select, insert, update, delete on table public.orders to authenticated;
grant select, insert, update, delete on table public.notifications to authenticated;

-- Drop & recreate policies cleanly so re-running never errors
drop policy if exists "manager_all_settings" on public.settings;
create policy "manager_all_settings"
  on public.settings
  for all
  to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "manager_all_students" on public.students;
create policy "manager_all_students"
  on public.students
  for all
  to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "manager_all_orders" on public.orders;
create policy "manager_all_orders"
  on public.orders
  for all
  to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "manager_all_notifications" on public.notifications;
create policy "manager_all_notifications"
  on public.notifications
  for all
  to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

-- ============================================================
-- Public Safe Functions (RPC) for the Student Website
-- ============================================================

-- A) Public tutorial status: returns ONLY counts + sold-out flag (zero personal data)
create or replace function public.get_public_tutorial_status()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer := 5;
  v_manual boolean := false;
  v_offset integer := 0;
  v_paid integer := 0;
  v_taken integer := 0;
  v_sold_out boolean := false;
begin
  select s.tutorial_limit, s.manual_sold_out, s.spots_offset
    into v_limit, v_manual, v_offset
    from public.settings s
   where s.id = 1;

  v_limit := greatest(1, coalesce(v_limit, 5));
  v_manual := coalesce(v_manual, false);
  v_offset := greatest(0, coalesce(v_offset, 0));

  select coalesce(sum(o.tutorial_slots), 0)
    into v_paid
    from public.orders o
   where o.status <> 'cancelled';

  v_taken := least(v_limit, v_offset + v_paid);
  v_sold_out := v_manual or (v_taken >= v_limit);

  return jsonb_build_object(
    'tutorialLimit', v_limit,
    'tutorialSpotsTaken', v_taken,
    'spotsLeft', case when v_sold_out then 0 else greatest(0, v_limit - v_taken) end,
    'manualSoldOut', v_manual,
    'isSoldOut', v_sold_out
  );
end;
$$;

-- B) Register/update student from onboarding without exposing anyone else's data
create or replace function public.register_student(
  p_name text,
  p_gender text,
  p_level text,
  p_subjects text,
  p_ebook_key text,
  p_email text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := left(trim(coalesce(p_name, '')), 80);
  v_gender text := case when p_gender in ('Male', 'Female') then p_gender else '' end;
  v_level text := left(trim(coalesce(p_level, '100')), 10);
  v_subjects text := left(trim(coalesce(p_subjects, '')), 60);
  v_ebook_key text := left(trim(coalesce(p_ebook_key, '')), 30);
  v_email text := lower(left(trim(coalesce(p_email, '')), 120));
  v_existing public.students%rowtype;
begin
  if length(v_name) < 1 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$' then
    raise exception 'Invalid student details';
  end if;

  select * into v_existing
    from public.students
   where email = v_email;

  if found then
    if v_existing.name is distinct from v_name
       or v_existing.gender is distinct from v_gender
       or v_existing.level is distinct from v_level
       or v_existing.subjects is distinct from v_subjects then
      update public.students
         set name = v_name,
             gender = v_gender,
             level = v_level,
             subjects = v_subjects,
             ebook_key = v_ebook_key,
             updated_at = now()
       where email = v_email;

      insert into public.notifications (title, message, type, read)
      values (
        'Student updated details',
        v_name || ' (' || coalesce(nullif(v_gender, ''), '—') || ', ' || coalesce(nullif(v_subjects, ''), '100 Level') || ') updated their profile.',
        'student',
        false
      );
    end if;
  else
    insert into public.students (name, gender, level, subjects, ebook_key, email)
    values (v_name, v_gender, v_level, v_subjects, v_ebook_key, v_email);

    insert into public.notifications (title, message, type, read)
    values (
      'New student registered',
      v_name || ' (' || coalesce(nullif(v_gender, ''), '—') || ' · ' || coalesce(nullif(v_subjects, ''), '100 Level') || ') signed up.',
      'student',
      false
    );
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.get_public_tutorial_status() to anon, authenticated;
grant execute on function public.register_student(text, text, text, text, text, text) to anon, authenticated;

-- Refresh PostgREST schema cache immediately
notify pgrst, 'reload schema';
