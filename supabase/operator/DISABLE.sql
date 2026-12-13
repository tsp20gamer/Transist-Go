-- First turn TRANSITGO_PUBLIC_FEED_ENABLED off in the Edge Function secrets.
-- Then remove the polling job and delete the latest snapshot.
select cron.unschedule(jobid) from cron.job where jobname='transitgo-live-refresh';
delete from public.transitgo_latest_snapshot;
