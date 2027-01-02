-- ============================================================
-- ScholarSphere — Receipt Image Upload Update
-- Paste this into Supabase -> SQL Editor -> New query -> Run
-- Safe to run more than once.
-- ============================================================

-- 1) Private Storage bucket for payment receipt images (never publicly browsable)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'receipts',
  'receipts',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

-- Allow anonymous students to UPLOAD a receipt image only (cannot read or list!)
drop policy if exists "public_upload_receipts" on storage.objects;
create policy "public_upload_receipts"
  on storage.objects
  for insert
  to anon, authenticated
  with check (bucket_id = 'receipts');

-- Only the signed-in manager can VIEW or DELETE receipt images
drop policy if exists "manager_read_receipts" on storage.objects;
create policy "manager_read_receipts"
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'receipts' and auth.role() = 'authenticated');

drop policy if exists "manager_delete_receipts" on storage.objects;
create policy "manager_delete_receipts"
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'receipts' and auth.role() = 'authenticated');

-- 2) Receipts table (linked to your Private Manager App)
create table if not exists public.receipts (
  id uuid primary key default gen_random_uuid(),
  ref text not null,
  student_name text not null,
  gender text not null default '',
  level text not null default '100',
  subjects text not null default '',
  email text not null,
  offer_id text not null,
  offer_title text not null,
  amount integer not null default 0,
  image_path text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

create index if not exists idx_receipts_created_at on public.receipts (created_at desc);

alter table public.receipts enable row level security;
revoke all on table public.receipts from anon;
grant select, insert, update, delete on table public.receipts to authenticated;

drop policy if exists "manager_all_receipts" on public.receipts;
create policy "manager_all_receipts"
  on public.receipts
  for all
  to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

-- 3) Safe public RPC for students to submit their receipt metadata after uploading image
create or replace function public.submit_receipt(
  p_ref text,
  p_name text,
  p_gender text,
  p_level text,
  p_subjects text,
  p_email text,
  p_offer_id text,
  p_offer_title text,
  p_amount integer,
  p_image_path text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ref text := left(trim(coalesce(p_ref, '')), 40);
  v_name text := left(trim(coalesce(p_name, '')), 80);
  v_gender text := case when p_gender in ('Male', 'Female') then p_gender else '' end;
  v_level text := left(trim(coalesce(p_level, '100')), 10);
  v_subjects text := left(trim(coalesce(p_subjects, '')), 60);
  v_email text := lower(left(trim(coalesce(p_email, '')), 120));
  v_offer_id text := left(trim(coalesce(p_offer_id, '')), 40);
  v_offer_title text := left(trim(coalesce(p_offer_title, '')), 120);
  v_amount integer := greatest(0, coalesce(p_amount, 0));
  v_image_path text := left(trim(coalesce(p_image_path, '')), 260);
begin
  if length(v_name) < 1 or length(v_image_path) < 3 then
    raise exception 'Missing receipt details';
  end if;

  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$' then
    raise exception 'Invalid email';
  end if;

  insert into public.receipts (
    ref, student_name, gender, level, subjects, email, offer_id, offer_title, amount, image_path, status
  )
  values (
    v_ref, v_name, v_gender, v_level, v_subjects, v_email, v_offer_id, v_offer_title, v_amount, v_image_path, 'pending'
  );

  insert into public.notifications (title, message, type, read)
  values (
    'New receipt uploaded!',
    v_name || ' sent a receipt for ' || v_offer_title || ' (₦' || to_char(v_amount, 'FM999,999,999') || ').',
    'receipt',
    false
  );

  return jsonb_build_object('ok', true, 'ref', v_ref);
end;
$$;

grant execute on function public.submit_receipt(text, text, text, text, text, text, text, text, integer, text) to anon, authenticated;

notify pgrst, 'reload schema';
