-- 1) Pastikan jadual booking_requests wujud (jika belum ada)
create table if not exists public.booking_requests (
  id uuid primary key default gen_random_uuid(),
  parent_name text not null default '',
  phone text not null default '',
  location text not null default '',
  req_date date,
  start_time text not null default '',
  end_time text not null default '',
  children text not null default '',
  adult_at_home text default '',
  pickup_dropoff text default 'No',
  notes text default '',
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2) Clients: tambah race & kids (jsonb)
alter table public.clients
  add column if not exists race text default '',
  add column if not exists kids jsonb not null default '[]'::jsonb;

-- 3) Bookings: tambah outing
alter table public.bookings
  add column if not exists outing text default '';

-- 4) Booking requests: tambah lajur baru & elak not-null constraint sangkut
alter table public.booking_requests
  add column if not exists race text default '',
  add column if not exists kids jsonb not null default '[]'::jsonb,
  add column if not exists outing text default '',
  add column if not exists outing_details text default '';

alter table public.booking_requests
  alter column notes drop not null,
  alter column notes set default '',
  alter column adult_at_home drop not null,
  alter column adult_at_home set default '',
  alter column pickup_dropoff drop not null,
  alter column pickup_dropoff set default 'No';

-- 5) Trigger updated_at untuk booking_requests
drop trigger if exists touch_booking_requests on public.booking_requests;
create trigger touch_booking_requests
  before update on public.booking_requests
  for each row execute function public.touch_updated_at();

-- 6) RLS & permission untuk booking_requests
alter table public.booking_requests enable row level security;

revoke all on public.booking_requests from anon;
grant insert on public.booking_requests to anon, authenticated;
grant select, update, delete on public.booking_requests to authenticated;

drop policy if exists "public can submit requests" on public.booking_requests;
create policy "public can submit requests" on public.booking_requests
  for insert to anon, authenticated
  with check (status = 'pending');

drop policy if exists "logged-in manage requests" on public.booking_requests;
create policy "logged-in manage requests" on public.booking_requests
  for all to authenticated
  using (true)
  with check (true);

-- 7) Masukkan booking_requests ke Realtime jika belum ada
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'booking_requests'
  ) then
    alter publication supabase_realtime add table public.booking_requests;
  end if;
end $$;