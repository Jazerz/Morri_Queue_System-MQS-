-- Optional only. Run as postgres AFTER approval and configuration.
-- Requires Supabase Cron, pg_net and Vault. Keep the key out of SQL text/logs.
-- Create Vault entries mqs_tracking_url (full HTTPS endpoint on the verified
-- deployment) and mqs_tracking_secret (same secret as TRACKING_CRON_SECRET).
begin;
do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name='mqs_tracking_url'
    and decrypted_secret ~ '^https://[a-zA-Z0-9.-]+/api/tracking/cron$')
    or not exists (select 1 from vault.decrypted_secrets where name='mqs_tracking_secret'
    and length(decrypted_secret)>=32) then
    raise exception 'Configure the tracking URL and secret in Vault first';
  end if;
end $$;
select cron.schedule('mqs-ems-hourly','7 * * * *',$job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='mqs_tracking_url'),
    headers := jsonb_build_object('Content-Type','application/json','Authorization',
      'Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='mqs_tracking_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
$job$);
commit;
-- To stop, set TRACKING_AUTO_SYNC_ENABLED=false, redeploy, and run:
-- select cron.unschedule('mqs-ems-hourly');
