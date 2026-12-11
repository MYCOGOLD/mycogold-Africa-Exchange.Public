-- MFPI dual index methodology: independent indicative and verified indices.
-- Base index level is preserved at 99.06654. Commodity base prices are intentionally
-- NULL until approved baseline observations are entered; no historical prices are invented.

create schema if not exists private;

alter table public.listings
  add column if not exists country_code text not null default 'KE',
  add column if not exists currency_code text not null default 'KES',
  add column if not exists unit_code text;

alter table public.verified_trades
  add column if not exists country_code text not null default 'KE',
  add column if not exists currency_code text not null default 'KES',
  add column if not exists unit_code text,
  add column if not exists settlement_reference text,
  add column if not exists market_id uuid references public.hubs(id);

create table if not exists public.mfpi_basket_config (
  commodity_key text primary key,
  display_name text not null,
  unit_code text not null,
  basket_weight numeric(12,8) not null check (basket_weight > 0 and basket_weight <= 1),
  base_price_kes numeric(14,4),
  base_period date not null default date '2026-12-01',
  lambda_per_day numeric(12,8) not null default 0.10 check (lambda_per_day >= 0),
  lambda_status text not null default 'PROVISIONAL' check (lambda_status in ('PROVISIONAL','CALIBRATED')),
  is_active boolean not null default true,
  updated_at timestamptz not null default now(),
  check (base_price_kes is null or base_price_kes > 0)
);

insert into public.mfpi_basket_config
  (commodity_key, display_name, unit_code, basket_weight, lambda_per_day)
values
  ('mushroom','Mushrooms','kg',1.0/6.0,0.18),
  ('potatoes','Potatoes','kg',1.0/6.0,0.10),
  ('tomatoes','Tomatoes','kg',1.0/6.0,0.08),
  ('onions','Onions','kg',1.0/6.0,0.10),
  ('kales','Kales','kg',1.0/6.0,0.10),
  ('cabbage','Cabbage','kg',1.0/6.0,0.10)
on conflict (commodity_key) do nothing;

create table if not exists public.mfpi_fx_rates (
  currency_code text primary key,
  kes_per_unit numeric(18,8) not null check (kes_per_unit > 0),
  observed_at timestamptz not null default now(),
  source text not null,
  is_verified boolean not null default false
);

insert into public.mfpi_fx_rates(currency_code,kes_per_unit,source,is_verified)
values ('KES',1,'MYCOGOLD fixed KES reference',true)
on conflict (currency_code) do nothing;

create table if not exists public.mfpi_commodity_daily (
  id bigint generated always as identity primary key,
  index_type text not null check (index_type in ('INDICATIVE','VERIFIED')),
  commodity_key text not null references public.mfpi_basket_config(commodity_key),
  snapshot_date date not null,
  observed_price_kes numeric(14,4) not null check (observed_price_kes > 0),
  base_price_kes numeric(14,4),
  commodity_index numeric(16,6),
  observation_count integer not null,
  quantity_total numeric(18,4) not null,
  distinct_buyers integer not null default 0,
  distinct_sellers integer not null default 0,
  region_count integer not null default 0,
  computed_at timestamptz not null default now(),
  unique(index_type,commodity_key,snapshot_date)
);

create table if not exists public.mfpi_global_daily (
  id bigint generated always as identity primary key,
  index_type text not null check (index_type in ('INDICATIVE','VERIFIED')),
  snapshot_date date not null,
  index_value numeric(16,6),
  base_value numeric(12,5) not null default 99.06654,
  status text not null check (status in ('UNPUBLISHED','LOW_CONFIDENCE','PUBLISHED','STALE')),
  basket_coverage numeric(8,6) not null default 0,
  contributing_commodities integer not null default 0,
  observation_count integer not null default 0,
  distinct_buyers integer not null default 0,
  distinct_sellers integer not null default 0,
  computed_at timestamptz not null default now(),
  methodology_version text not null default 'MFPI-DUAL-1.0',
  unique(index_type,snapshot_date)
);

alter table public.mfpi_basket_config enable row level security;
alter table public.mfpi_fx_rates enable row level security;
alter table public.mfpi_commodity_daily enable row level security;
alter table public.mfpi_global_daily enable row level security;

drop policy if exists mfpi_basket_public_read on public.mfpi_basket_config;
create policy mfpi_basket_public_read on public.mfpi_basket_config for select to anon,authenticated using (is_active);
drop policy if exists mfpi_fx_public_read on public.mfpi_fx_rates;
create policy mfpi_fx_public_read on public.mfpi_fx_rates for select to anon,authenticated using (is_verified);
drop policy if exists mfpi_commodity_daily_public_read on public.mfpi_commodity_daily;
create policy mfpi_commodity_daily_public_read on public.mfpi_commodity_daily for select to anon,authenticated using (true);
drop policy if exists mfpi_global_daily_public_read on public.mfpi_global_daily;
create policy mfpi_global_daily_public_read on public.mfpi_global_daily for select to anon,authenticated using (true);

grant select on public.mfpi_basket_config, public.mfpi_fx_rates,
  public.mfpi_commodity_daily, public.mfpi_global_daily to anon,authenticated;
revoke insert,update,delete,truncate,references,trigger on public.mfpi_basket_config,
  public.mfpi_fx_rates,public.mfpi_commodity_daily,public.mfpi_global_daily from anon,authenticated;
grant all on public.mfpi_commodity_daily_id_seq, public.mfpi_global_daily_id_seq to service_role;

create index if not exists mfpi_listings_global_lookup
  on public.listings(status,product,country_code,currency_code,unit_code,updated_at)
  where status='active' and price>0 and quantity>0;
create index if not exists mfpi_verified_trades_global_lookup
  on public.verified_trades(verified_at,category,country_code,currency_code,unit_code)
  where verified_price_kes>0 and verified_kg>0;

create or replace function private.compute_mfpi_global_indices()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_day date := (pg_catalog.now() at time zone 'Africa/Nairobi')::date;
  v_rows integer := 0;
  v_type text;
  v_coverage numeric(8,6);
  v_contributors integer;
  v_observations integer;
  v_buyers integer;
  v_sellers integer;
  v_value numeric(16,6);
  v_status text;
begin
  delete from public.mfpi_commodity_daily where snapshot_date=v_day;

  -- INDICATIVE: seller asking prices, freshness adjusted, never described as completed trades.
  with source_rows as (
    select lower(btrim(l.product)) commodity_key,
      (l.price * fx.kes_per_unit) / nullif(1,0) price_kes,
      l.quantity quantity,
      greatest(extract(epoch from (pg_catalog.now()-coalesce(l.updated_at,l.created_at)))/86400.0,0) age_days,
      l.seller_id,
      coalesce(nullif(lower(btrim(l.location)),''),'unknown') region_key,
      b.lambda_per_day
    from public.listings l
    join public.mfpi_basket_config b on b.commodity_key=lower(btrim(l.product))
      and b.is_active and l.unit_code=b.unit_code
    join public.mfpi_fx_rates fx on fx.currency_code=l.currency_code and fx.is_verified
    where l.status='active' and l.price>0 and l.quantity>0
      and l.verified_at is not null and l.seller_verified_at is not null
      and l.country_code is not null
  ), adjusted as (
    select *,price_kes*pg_catalog.exp(-lambda_per_day*age_days) adjusted_price
    from source_rows
  ), ranked as (
    select *,sum(quantity) over(partition by commodity_key order by adjusted_price,seller_id) cumulative_qty,
      sum(quantity) over(partition by commodity_key) total_qty
    from adjusted
  ), medians as (
    select distinct on(commodity_key) commodity_key,adjusted_price observed_price_kes,total_qty
    from ranked where cumulative_qty>=total_qty/2
    order by commodity_key,adjusted_price
  ), counts as (
    select commodity_key,count(*) observation_count,sum(quantity) quantity_total,
      count(distinct seller_id) distinct_sellers,count(distinct region_key) region_count
    from source_rows group by commodity_key
  )
  insert into public.mfpi_commodity_daily
    (index_type,commodity_key,snapshot_date,observed_price_kes,base_price_kes,commodity_index,
     observation_count,quantity_total,distinct_sellers,region_count)
  select 'INDICATIVE',m.commodity_key,v_day,m.observed_price_kes,b.base_price_kes,
    case when b.base_price_kes>0 then 99.06654*m.observed_price_kes/b.base_price_kes end,
    c.observation_count,c.quantity_total,c.distinct_sellers,c.region_count
  from medians m join counts c using(commodity_key)
  join public.mfpi_basket_config b using(commodity_key);

  -- VERIFIED: only trade rows with a settlement reference and verified trade evidence.
  with source_rows as (
    select lower(btrim(t.category)) commodity_key,
      t.verified_price_kes*fx.kes_per_unit price_kes,
      t.verified_kg quantity,t.buyer_id,t.seller_id,
      coalesce(t.market_id::text,'unknown') region_key
    from public.verified_trades t
    join public.mfpi_basket_config b on b.commodity_key=lower(btrim(t.category))
      and b.is_active and t.unit_code=b.unit_code
    join public.mfpi_fx_rates fx on fx.currency_code=t.currency_code and fx.is_verified
    where t.verified_price_kes>0 and t.verified_kg>0
      and t.currency_code='KES' -- verified_price_kes is already denominated in KES; exclude other currencies until native-price evidence is stored\n      and t.verified_at is not null and nullif(btrim(t.settlement_reference),'') is not null
  ), ranked as (
    select *,sum(quantity) over(partition by commodity_key order by price_kes,buyer_id,seller_id) cumulative_qty,
      sum(quantity) over(partition by commodity_key) total_qty
    from source_rows
  ), medians as (
    select distinct on(commodity_key) commodity_key,price_kes observed_price_kes,total_qty
    from ranked where cumulative_qty>=total_qty/2
    order by commodity_key,price_kes
  ), counts as (
    select commodity_key,count(*) observation_count,sum(quantity) quantity_total,
      count(distinct buyer_id) distinct_buyers,count(distinct seller_id) distinct_sellers,
      count(distinct region_key) region_count
    from source_rows group by commodity_key
  )
  insert into public.mfpi_commodity_daily
    (index_type,commodity_key,snapshot_date,observed_price_kes,base_price_kes,commodity_index,
     observation_count,quantity_total,distinct_buyers,distinct_sellers,region_count)
  select 'VERIFIED',m.commodity_key,v_day,m.observed_price_kes,b.base_price_kes,
    case when b.base_price_kes>0 then 99.06654*m.observed_price_kes/b.base_price_kes end,
    c.observation_count,c.quantity_total,c.distinct_buyers,c.distinct_sellers,c.region_count
  from medians m join counts c using(commodity_key)
  join public.mfpi_basket_config b using(commodity_key);

  foreach v_type in array array['INDICATIVE','VERIFIED'] loop
    select
      coalesce(sum(b.basket_weight) filter(where d.commodity_index is not null),0),
      count(*) filter(where d.commodity_index is not null),
      coalesce(sum(d.observation_count),0),
      coalesce(sum(d.distinct_buyers),0),
      coalesce(sum(d.distinct_sellers),0),
      case when sum(b.basket_weight) filter(where d.commodity_index is not null)>0
        then sum(b.basket_weight*d.commodity_index) filter(where d.commodity_index is not null)
          / sum(b.basket_weight) filter(where d.commodity_index is not null)
      end
    into v_coverage,v_contributors,v_observations,v_buyers,v_sellers,v_value
    from public.mfpi_basket_config b
    left join public.mfpi_commodity_daily d
      on d.commodity_key=b.commodity_key and d.index_type=v_type and d.snapshot_date=v_day
    where b.is_active;

    if v_coverage=0 or v_value is null then
      v_status := 'UNPUBLISHED';
    elsif v_coverage<0.60 or v_contributors<3 then
      v_status := 'LOW_CONFIDENCE';
    elsif v_type='VERIFIED' and (v_observations<5 or v_buyers<3 or v_sellers<3) then
      v_status := 'LOW_CONFIDENCE';
    elsif v_type='INDICATIVE' and v_observations<3 then
      v_status := 'LOW_CONFIDENCE';
    else
      v_status := 'PUBLISHED';
    end if;

    insert into public.mfpi_global_daily
      (index_type,snapshot_date,index_value,status,basket_coverage,contributing_commodities,
       observation_count,distinct_buyers,distinct_sellers,computed_at)
    values
      (v_type,v_day,case when v_status='PUBLISHED' then v_value end,v_status,
       v_coverage,v_contributors,v_observations,v_buyers,v_sellers,pg_catalog.now())
    on conflict(index_type,snapshot_date) do update set
      index_value=excluded.index_value,status=excluded.status,
      basket_coverage=excluded.basket_coverage,
      contributing_commodities=excluded.contributing_commodities,
      observation_count=excluded.observation_count,
      distinct_buyers=excluded.distinct_buyers,distinct_sellers=excluded.distinct_sellers,
      computed_at=excluded.computed_at,methodology_version='MFPI-DUAL-1.0';
    v_rows := v_rows+1;
  end loop;
  return v_rows;
end;
$function$;

revoke all on function private.compute_mfpi_global_indices() from public,anon,authenticated;
grant usage on schema private to service_role;
grant execute on function private.compute_mfpi_global_indices() to service_role;

create or replace function private.refresh_mfpi_global_after_listing_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform private.compute_mfpi_global_indices();
  return null;
end;
$function$;
revoke all on function private.refresh_mfpi_global_after_listing_change() from public,anon,authenticated;

drop trigger if exists mfpi_global_listing_refresh on public.listings;
create trigger mfpi_global_listing_refresh
after insert or update or delete on public.listings
for each statement execute function private.refresh_mfpi_global_after_listing_change();

create or replace function private.refresh_mfpi_global_after_trade_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform private.compute_mfpi_global_indices();
  return null;
end;
$function$;
revoke all on function private.refresh_mfpi_global_after_trade_change() from public,anon,authenticated;

drop trigger if exists mfpi_global_trade_refresh on public.verified_trades;
create trigger mfpi_global_trade_refresh
after insert or update or delete on public.verified_trades
for each statement execute function private.refresh_mfpi_global_after_trade_change();

-- Create a daily refresh only when pg_cron is already enabled. Do not silently install extensions.
do $$
begin
  if exists(select 1 from pg_catalog.pg_extension where extname='pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname='mfpi-global-dual-index-daily';
    perform cron.schedule('mfpi-global-dual-index-daily','10 21 * * *',
      'select private.compute_mfpi_global_indices();');
  end if;
end
$$;

select private.compute_mfpi_global_indices();
