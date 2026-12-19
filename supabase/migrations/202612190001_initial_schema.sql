-- ServerPulse initial schema
-- Run in the Supabase SQL Editor or apply with the Supabase CLI.

create table if not exists public.servers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  ip_address inet not null,
  location text not null default 'Unknown',
  description text,
  monitoring_enabled boolean not null default true,
  interval_seconds integer not null default 30
    check (interval_seconds between 5 and 86400),
  timeout_ms integer not null default 3000
    check (timeout_ms between 100 and 60000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ping_logs (
  id bigint generated always as identity primary key,
  server_id uuid not null
    references public.servers(id) on delete restrict,
  status text not null
    check (status in ('UP', 'DOWN')),
  latency_ms numeric(10, 2)
    check (latency_ms is null or latency_ms >= 0),
  packet_loss_pct numeric(5, 2) not null default 0
    check (packet_loss_pct between 0 and 100),
  error_message text,
  probe_source text not null default 'icmp-worker',
  checked_at timestamptz not null default now(),
  constraint ping_logs_up_requires_latency
    check (status <> 'UP' or latency_ms is not null)
);

create index if not exists idx_servers_monitoring_name
  on public.servers (monitoring_enabled, name);

create index if not exists idx_ping_logs_server_checked_at
  on public.ping_logs (server_id, checked_at desc, id desc);

create index if not exists idx_ping_logs_checked_at
  on public.ping_logs (checked_at desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_servers_updated_at on public.servers;
create trigger trg_servers_updated_at
before update on public.servers
for each row execute function public.set_updated_at();

-- Latest result per server. Keep the raw history in ping_logs.
create or replace view public.server_status_latest
with (security_invoker = true)
as
select
  s.id,
  s.name,
  host(s.ip_address) as ip_address,
  s.location,
  s.description,
  s.monitoring_enabled,
  s.interval_seconds,
  s.timeout_ms,
  latest.status as latest_status,
  latest.latency_ms,
  latest.packet_loss_pct,
  latest.error_message,
  latest.probe_source,
  latest.checked_at as latest_checked_at
from public.servers as s
left join lateral (
  select
    pl.status,
    pl.latency_ms,
    pl.packet_loss_pct,
    pl.error_message,
    pl.probe_source,
    pl.checked_at
  from public.ping_logs as pl
  where pl.server_id = s.id
  order by pl.checked_at desc, pl.id desc
  limit 1
) as latest on true;

-- Lock down direct client access. Server-side code uses SUPABASE_SECRET_KEY.
alter table public.servers enable row level security;
alter table public.ping_logs enable row level security;

revoke all on table public.servers from anon, authenticated;
revoke all on table public.ping_logs from anon, authenticated;
revoke all on table public.server_status_latest from anon, authenticated;

grant usage on schema public to service_role;
grant all on table public.servers to service_role;
grant all on table public.ping_logs to service_role;
grant select on table public.server_status_latest to service_role;
grant usage, select on sequence public.ping_logs_id_seq to service_role;

-- Optional starter inventory. Replace these RFC1918 example addresses
-- with the real management IPs before enabling the monitoring worker.
insert into public.servers (name, ip_address, location, description)
values
  ('Core Router Jakarta', '10.10.10.1', 'Jakarta, ID', 'Core network router'),
  ('VPS Web Utama', '10.10.10.2', 'Jakarta, ID', 'Primary web VPS'),
  ('Database Node', '10.10.10.3', 'Jakarta, ID', 'Primary database node'),
  ('Backup Storage', '10.10.10.4', 'Jakarta, ID', 'Backup storage node')
on conflict (name) do nothing;
