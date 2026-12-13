-- DO NOT EXECUTE before written permission is confirmed for public display / redistribution,
-- polling interval, and latest-position retention. Nothing schedules by default.
-- First create these Vault secrets in the dashboard without putting values in chat:
--   transitgo_ingest_url : https://<ref>.supabase.co/functions/v1/transitgo-live/ingest
--   transitgo_cron_key : independent, random 32-byte base64url key (43 characters).
-- The exact same key belongs in Edge Function secret TRANSITGO_CRON_KEY.
-- Set TRANSITGO_PUBLIC_FEED_ENABLED=true only once the feed permission is recorded.
-- Enable Cron and pg_net in the Dashboard before running this file.
do $$
begin
  if (select count(*) from vault.decrypted_secrets
      where name in ('transitgo_ingest_url','transitgo_cron_key')) <> 2 then
    raise exception 'Missing TransitGo Vault inputs';
  end if;
end $$;

select cron.schedule('transitgo-live-refresh','30 seconds',$job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='transitgo_ingest_url'),
    headers := jsonb_build_object('Content-Type','application/json','X-TransitGo-Cron-Key',
       (select decrypted_secret from vault.decrypted_secrets where name='transitgo_cron_key')),
    body := '{}'::jsonb, timeout_milliseconds := 24000
  );
$job$);

-- Keep metadata-only cron logs bounded; this doesn't retain any GPS coordinates.
select cron.schedule('transitgo-live-prune-cron-logs','10 3 * * *',$job$
  delete from cron.job_run_details where end_time < now()-interval '2 days'
  and jobid in (select jobid from cron.job where jobname like 'transitgo-live-%');
$job$);
