-- MFPI Phase 0: align the trusted database calculation with lib/mfpi.ts.
-- Only server-verified completed trades are eligible. Trust score is metadata
-- and is never a price or quantity weight.
create or replace function public.compute_mfpi_daily()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_trade_date date := (pg_catalog.now() at time zone 'Africa/Nairobi')::date;
  v_category text;
  v_weighted_price numeric;
  v_total_kg numeric;
  v_trade_count integer;
  v_index numeric;
begin
  -- Always write the global row, including when there are zero verified trades.
  for v_category in
    select categories.category
    from (
      select 'ALL'::text as category
      union
      select distinct vt.category
      from public.verified_trades as vt
      where (vt.verified_at at time zone 'Africa/Nairobi')::date = v_trade_date
      union
      select md.category
      from public.mfpi_daily as md
      where md.trade_date = v_trade_date and md.category <> 'ALL'
    ) as categories
    order by case when categories.category = 'ALL' then 0 else 1 end, categories.category
  loop
    select
      coalesce(
        sum(vt.verified_price_kes * vt.verified_kg)
          / nullif(sum(vt.verified_kg), 0),
        0
      ),
      coalesce(sum(vt.verified_kg), 0),
      count(*)::integer
    into v_weighted_price, v_total_kg, v_trade_count
    from public.verified_trades as vt
    where (vt.verified_at at time zone 'Africa/Nairobi')::date = v_trade_date
      and vt.verified_price_kes > 0
      and vt.verified_kg > 0
      and (v_category = 'ALL' or vt.category = v_category);

    v_index := case
      when v_trade_count >= 5 then
        99.06654::numeric
          + ((v_weighted_price - 52::numeric) / 52::numeric * 100::numeric)
      else null
    end;

    insert into public.mfpi_daily (
      category, mfpi_value, total_verified_kg, total_verified_trades,
      status, trade_date, computed_at
    )
    values (
      v_category, v_index, v_total_kg, v_trade_count,
      case when v_trade_count >= 5 then 'PUBLISHED' else 'UNPUBLISHED' end,
      v_trade_date, pg_catalog.now()
    )
    on conflict (category, trade_date) do update set
      mfpi_value = excluded.mfpi_value,
      total_verified_kg = excluded.total_verified_kg,
      total_verified_trades = excluded.total_verified_trades,
      status = excluded.status,
      computed_at = excluded.computed_at;
  end loop;
end;
$function$;

alter function public.compute_mfpi_daily() set search_path = '';
revoke all on function public.compute_mfpi_daily() from public, anon, authenticated;
grant execute on function public.compute_mfpi_daily() to service_role;

-- Recompute once per INSERT statement so newly verified trades update the
-- current Nairobi trading-day index without a browser-side write.
create or replace function public.refresh_mfpi_daily_after_verified_trade()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform public.compute_mfpi_daily();
  return null;
end;
$function$;

alter function public.refresh_mfpi_daily_after_verified_trade() set search_path = '';
revoke all on function public.refresh_mfpi_daily_after_verified_trade() from public, anon, authenticated;
grant execute on function public.refresh_mfpi_daily_after_verified_trade() to service_role;

drop trigger if exists refresh_mfpi_daily_after_verified_trade on public.verified_trades;
create trigger refresh_mfpi_daily_after_verified_trade
after insert on public.verified_trades
for each statement
execute function public.refresh_mfpi_daily_after_verified_trade();

-- Daily MFPI rows are aggregate public data: read-only for browser roles.
-- Existing RLS remains enabled with the mfpi read all SELECT policy.
revoke all on table public.mfpi_daily from anon, authenticated;
grant select on table public.mfpi_daily to anon, authenticated;

-- Seed today's explicit zero-trade snapshot.
select public.compute_mfpi_daily();
