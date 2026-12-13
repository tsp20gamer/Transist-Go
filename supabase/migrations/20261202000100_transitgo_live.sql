begin;
create table public.transitgo_latest_snapshot (
  singleton boolean primary key default true check (singleton),
  observed_at bigint not null,
  vehicles jsonb not null check (jsonb_typeof(vehicles)='array' and jsonb_array_length(vehicles)<=15000)
);
alter table public.transitgo_latest_snapshot enable row level security;
revoke all on public.transitgo_latest_snapshot from public, anon, authenticated;
grant select,insert,update,delete on public.transitgo_latest_snapshot to service_role;

-- A full snapshot replaces the previous one atomically. Never accept a regression.
create function public.transitgo_replace_latest(feed_stamp bigint, positions jsonb)
returns void language sql security invoker set search_path='' as $$
  insert into public.transitgo_latest_snapshot (observed_at,vehicles)
  values (feed_stamp,positions)
  on conflict (singleton) do update set
    observed_at=excluded.observed_at, vehicles=excluded.vehicles
  where transitgo_latest_snapshot.observed_at < excluded.observed_at;
$$;

-- Only the server role can enter this function. Return a small viewport, never history.
create function public.transitgo_read_latest(west float8, south float8, east float8, north float8)
returns jsonb language sql security invoker set search_path='' as $$
  with snapshot as (
    select observed_at,vehicles from public.transitgo_latest_snapshot
    where observed_at between extract(epoch from now())-90 and extract(epoch from now())+5
  ), pin as (
    select value from snapshot, lateral jsonb_array_elements(vehicles) as v(value)
    where (value->>'timestamp')::bigint between extract(epoch from now())-90 and extract(epoch from now())+5
      and (value->>'lon')::float8 between west and east
      and (value->>'lat')::float8 between south and north
    limit 251
  )
  select jsonb_build_object('feed_time',(select observed_at from snapshot),
      'truncated',(select count(*)>250 from pin),
      'vehicles',coalesce((select jsonb_agg(value) from (select value from pin limit 250) bounded),'[]'::jsonb))
  ;
$$;

create function public.transitgo_purge_expired()
returns void language sql security invoker set search_path='' as $$
  delete from public.transitgo_latest_snapshot where observed_at < extract(epoch from now())-120;
$$;

revoke all on function public.transitgo_replace_latest(bigint,jsonb), public.transitgo_read_latest(float8,float8,float8,float8), public.transitgo_purge_expired() from public, anon, authenticated;
grant execute on function public.transitgo_replace_latest(bigint,jsonb), public.transitgo_read_latest(float8,float8,float8,float8), public.transitgo_purge_expired() to service_role;
commit;
