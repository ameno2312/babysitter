-- Babysitter Planner: run this ONCE in Supabase > SQL Editor > New query > Run.

-- 1) TABLES (text ids because the app generates its own ids)
create table if not exists public.clients (
  id text primary key,
  parent text not null,
  phone text default '', address text default '', emergency text default '',
  children text default '', alert text default '', routine text default '',
  updated_at timestamptz not null default now()
);
create table if not exists public.bookings (
  id text primary key,
  client_id text not null references public.clients(id) on delete cascade,
  session_date date not null,
  start_time text not null, end_time text not null,
  rate_type text not null default 'hour' check (rate_type in ('hour','session')),
  rate numeric(10,2) not null default 0,
  transport numeric(10,2) not null default 0,
  overtime numeric(10,2) not null default 0,
  holiday numeric(10,2) not null default 0,
  deposit numeric(10,2) not null default 0,
  status text not null default 'confirmed' check (status in ('inquiry','confirmed','completed','cancelled')),
  notes text default '',
  updated_at timestamptz not null default now()
);
create index if not exists bookings_client_idx on public.bookings(client_id);
create index if not exists bookings_date_idx on public.bookings(session_date);
create table if not exists public.invoices (      -- one invoice per booking
  booking_id text primary key references public.bookings(id) on delete cascade,
  invoice_no text not null,
  invoice_date date not null,
  fully_paid boolean not null default false,
  updated_at timestamptz not null default now()
);
create table if not exists public.settings (      -- single row, id = 'main'
  id text primary key default 'main',
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 2) updated_at trigger, 3) ROW LEVEL SECURITY, 4) REALTIME
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

do $$
declare t text;
begin
  foreach t in array array['clients','bookings','invoices','settings'] loop
    execute format('drop trigger if exists touch_%1$s on public.%1$I', t);
    execute format('create trigger touch_%1$s before update on public.%1$I for each row execute function public.touch_updated_at()', t);

    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);                 -- not-logged-in visitors: no access at all
    execute format('drop policy if exists "logged-in users only" on public.%I', t);
    execute format('create policy "logged-in users only" on public.%I for all to authenticated using (true) with check (true)', t);
    -- Optional extra lock (replace "using (true) with check (true)" above with):
    --   using ((auth.jwt() ->> 'email') in ('you@example.com','partner@example.com'))
    --   with check ((auth.jwt() ->> 'email') in ('you@example.com','partner@example.com'))

    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
