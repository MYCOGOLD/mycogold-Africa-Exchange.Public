-- Enable Supabase's PostgreSQL scheduler for daily MFPI snapshots.
create extension if not exists pg_cron with schema pg_catalog;

do $$
begin
  perform cron.unschedule(jobid)
  from cron.job
  where jobname = 'mfpi-global-dual-index-daily';

  perform cron.schedule(
    'mfpi-global-dual-index-daily',
    '10 21 * * *',
    'select private.compute_mfpi_global_indices();'
  );
end
$$;
