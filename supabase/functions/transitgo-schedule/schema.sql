-- Applies only to the dedicated TransitGo project. No grants to users or clients.
begin;
create schema if not exists transitgo_schedule_private;
revoke all on schema transitgo_schedule_private from public, anon, authenticated;
create table if not exists transitgo_schedule_private.assets (
  name text primary key check (name ~ '^(catalog-(meta|routes|stops|patterns)|departures-[0-3][0-9a-f]|trips-[0-3][0-9a-f])$'),
  gzip bytea not null check (octet_length(gzip) between 20 and 600000),
  updated_at timestamptz not null default now()
);
alter table transitgo_schedule_private.assets enable row level security;
revoke all on transitgo_schedule_private.assets from public, anon, authenticated;

create table if not exists transitgo_schedule_private.seed_gate (
  one boolean primary key default true check (one),
  digest bytea not null check (octet_length(digest)=32),
  expires_at timestamptz not null
);
alter table transitgo_schedule_private.seed_gate enable row level security;
revoke all on transitgo_schedule_private.seed_gate from public, anon, authenticated;

create or replace function public.transitgo_schedule_read_asset(asset_name text)
returns text
language sql stable security definer
set search_path = pg_catalog
as $sql$
  select replace(encode(a.gzip, 'base64'), chr(10),'')
  from transitgo_schedule_private.assets a
  where a.name = asset_name
     and asset_name ~ '^(catalog-(meta|routes|stops|patterns)|departures-[0-3][0-9a-f]|trips-[0-3][0-9a-f])$';
$sql$;
revoke execute on function public.transitgo_schedule_read_asset(text) from public, anon, authenticated;
grant execute on function public.transitgo_schedule_read_asset(text) to service_role;

-- Temporary writer. It may only write named public schedule assets and only
-- when the owner arms a time-limited gate. It never accepts SQL or file paths.
create or replace function public.transitgo_schedule_seed_asset(asset_name text, asset_base64 text, seed_token text)
returns boolean
language plpgsql volatile security definer
set search_path = pg_catalog
as $sql$
declare body bytea;
begin
  if seed_token is null or seed_token !~ '^[0-9a-f]{64}$' or not exists (
    select 1 from transitgo_schedule_private.seed_gate g
    where g.one and g.expires_at > now()
      and g.digest = sha256(convert_to(seed_token, 'UTF8'))
  ) then
    return false;
  end if;
  if asset_name is null or asset_name !~ '^(catalog-(meta|routes|stops|patterns)|departures-[0-3][0-9a-f]|trips-[0-3][0-9a-f])$'
    or asset_base64 is null or octet_length(asset_base64) not between 28 and 800000
    or asset_base64 !~ '^[A-Za-z0-9+/]+={0,2}$'
  then
    return false;
  end if;
  body := decode(asset_base64, 'base64');
  if octet_length(body) not between 20 and 600000 or substring(body from 1 for 3) <> decode('1f8b08','hex') then
    return false;
  end if;
  insert into transitgo_schedule_private.assets as a(name,gzip)
  values(asset_name,body)
  on conflict(name) do update set gzip=excluded.gzip,updated_at=now()
    where a.gzip is distinct from excluded.gzip;
  return true;
exception when invalid_parameter_value or invalid_text_representation then
  return false;
end;
$sql$;
revoke execute on function public.transitgo_schedule_seed_asset(text,text,text) from public, anon, authenticated;
grant execute on function public.transitgo_schedule_seed_asset(text,text,text) to service_role;
commit;
