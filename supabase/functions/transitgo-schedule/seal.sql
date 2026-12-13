begin;
delete from transitgo_schedule_private.seed_gate;
drop function if exists public.transitgo_schedule_seed_asset(text,text,text);
commit;
