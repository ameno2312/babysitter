-- 1) Pastikan jadual booking_requests wujud (jika belum ada)
create table if not exists public.booking_requests (
  id uuid primary key default gen_random_uuid(),
  parent_name text not null default '',
  phone text not null default '',
  location text not null default '',
  req_date date,
  end_date date,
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
  add column if not exists outing text default '',
  add column if not exists end_date date;

-- 4) Booking requests: tambah lajur baru & elak not-null constraint sangkut
alter table public.booking_requests
  add column if not exists race text default '',
  add column if not exists kids jsonb not null default '[]'::jsonb,
  add column if not exists outing text default '',
  add column if not exists outing_details text default '',
  add column if not exists end_date date;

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

-- Public availability view: expose only busy date/time intervals, not client data or notes.
create or replace view public.public_busy_slots_v2 as
with raw_slots as (
  select
    req_date::date as start_date,
    nullif(end_date::text, '')::date as end_date,
    nullif(start_time::text, '')::time as start_time,
    nullif(end_time::text, '')::time as end_time,
    notes,
    coalesce(notes, '') ~* 'Schedule:[[:space:]]*same time each day' as daily_repeat
  from public.booking_requests
  where status = 'pending'
    and req_date is not null

  union all

  select
    date::date as start_date,
    nullif(end_date::text, '')::date as end_date,
    nullif(start::text, '')::time as start_time,
    nullif("end"::text, '')::time as end_time,
    notes,
    coalesce(notes, '') ~* 'Schedule:[[:space:]]*same time each day' as daily_repeat
  from public.bookings
  where status is distinct from 'cancelled'
    and date is not null
),
parsed_slots as (
  select
    start_date,
    coalesce(
      end_date,
      case
        when coalesce(notes, '') ~* 'End Date:[[:space:]]*[0-9]{4}-[0-9]{2}-[0-9]{2}'
          then substring(notes from 'End Date:[[:space:]]*([0-9]{4}-[0-9]{2}-[0-9]{2})')::date
      end,
      start_date
    ) as end_date,
    start_time,
    end_time,
    daily_repeat
  from raw_slots
),
valid_slots as (
  select
    *,
    case
      when not daily_repeat
        and start_date = end_date
        and end_time < start_time
        and end_time > time '00:00' then end_date + 1
      else end_date
    end as span_end
  from parsed_slots
  where start_date is not null
    and end_date >= start_date
    and start_time is not null
    and end_time is not null
),
daily_main as (
  select
    d.day::date as req_date,
    to_char(v.start_time, 'HH24:MI') as start_time,
    case when v.end_time <= v.start_time then '24:00' else to_char(v.end_time, 'HH24:MI') end as end_time,
    d.day::date as end_date,
    true as daily_repeat
  from valid_slots v
  cross join lateral generate_series(v.start_date::timestamp, v.end_date::timestamp, interval '1 day') as d(day)
  where v.daily_repeat
),
daily_overnight_spill as (
  select
    (d.day::date + 1) as req_date,
    '00:00'::text as start_time,
    to_char(v.end_time, 'HH24:MI') as end_time,
    (d.day::date + 1) as end_date,
    false as daily_repeat
  from valid_slots v
  cross join lateral generate_series(v.start_date::timestamp, v.end_date::timestamp, interval '1 day') as d(day)
  where v.daily_repeat
    and v.end_time <= v.start_time
    and v.end_time > time '00:00'
),
continuous_slots as (
  select
    d.day::date as req_date,
    case when d.day::date = v.start_date then to_char(v.start_time, 'HH24:MI') else '00:00' end as start_time,
    case
      when d.day::date < v.span_end then '24:00'
      when v.end_time = time '00:00'
        and (v.end_date > v.start_date or v.end_time <= v.start_time) then '24:00'
      else to_char(v.end_time, 'HH24:MI')
    end as end_time,
    d.day::date as end_date,
    false as daily_repeat
  from valid_slots v
  cross join lateral generate_series(v.start_date::timestamp, v.span_end::timestamp, interval '1 day') as d(day)
  where not v.daily_repeat
)
select req_date, start_time, end_time, end_date, daily_repeat from daily_main
union all
select req_date, start_time, end_time, end_date, daily_repeat from daily_overnight_spill
union all
select req_date, start_time, end_time, end_date, daily_repeat from continuous_slots;

grant select on public.public_busy_slots_v2 to anon, authenticated;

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