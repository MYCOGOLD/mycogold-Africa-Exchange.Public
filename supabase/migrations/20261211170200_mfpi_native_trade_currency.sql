-- Preserve native verified transaction prices before FX conversion.
alter table public.verified_trades
  add column if not exists verified_price_native numeric(14,4);

comment on column public.verified_trades.verified_price_kes is
  'Verified transaction price expressed in KES per configured unit.';
comment on column public.verified_trades.verified_price_native is
  'Original verified transaction price in currency_code, used for cross-currency normalization.';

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

  with source_rows as (
    select lower(btrim(l.product)) commodity_key,
      l.price*fx.kes_per_unit price_kes,l.quantity quantity,
      greatest(extract(epoch from (pg_catalog.now()-coalesce(l.updated_at,l.created_at)))/86400.0,0) age_days,
      l.seller_id,coalesce(nullif(lower(btrim(l.location)),''),'unknown') region_key,
      b.lambda_per_day
    from public.listings l
    join public.mfpi_basket_config b on b.commodity_key=lower(btrim(l.product))
      and b.is_active and l.unit_code=b.unit_code
    join public.mfpi_fx_rates fx on fx.currency_code=l.currency_code and fx.is_verified
    where l.status='active' and l.price>0 and l.quantity>0
      and l.verified_at is not null and l.seller_verified_at is not null
      and l.country_code is not null
  ), adjusted as (
    select *,price_kes*pg_catalog.exp(-lambda_per_day*age_days) adjusted_price from source_rows
  ), ranked as (
    select *,sum(quantity) over(partition by commodity_key order by adjusted_price,seller_id) cumulative_qty,
      sum(quantity) over(partition by commodity_key) total_qty from adjusted
  ), medians as (
    select distinct on(commodity_key) commodity_key,adjusted_price observed_price_kes,total_qty
    from ranked where cumulative_qty>=total_qty/2 order by commodity_key,adjusted_price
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
  from medians m join counts c using(commodity_key) join public.mfpi_basket_config b using(commodity_key);

  with source_rows as (
    select lower(btrim(t.category)) commodity_key,
      coalesce(t.verified_price_native,
        case when t.currency_code='KES' then t.verified_price_kes end)*fx.kes_per_unit price_kes,
      t.verified_kg quantity,t.buyer_id,t.seller_id,
      coalesce(t.market_id::text,'unknown') region_key
    from public.verified_trades t
    join public.mfpi_basket_config b on b.commodity_key=lower(btrim(t.category))
      and b.is_active and t.unit_code=b.unit_code
    join public.mfpi_fx_rates fx on fx.currency_code=t.currency_code and fx.is_verified
    where coalesce(t.verified_price_native,
        case when t.currency_code='KES' then t.verified_price_kes end)>0
      and t.verified_kg>0 and t.verified_at is not null
      and nullif(btrim(t.settlement_reference),'') is not null
  ), ranked as (
    select *,sum(quantity) over(partition by commodity_key order by price_kes,buyer_id,seller_id) cumulative_qty,
      sum(quantity) over(partition by commodity_key) total_qty from source_rows
  ), medians as (
    select distinct on(commodity_key) commodity_key,price_kes observed_price_kes,total_qty
    from ranked where cumulative_qty>=total_qty/2 order by commodity_key,price_kes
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
  from medians m join counts c using(commodity_key) join public.mfpi_basket_config b using(commodity_key);

  foreach v_type in array array['INDICATIVE','VERIFIED'] loop
    select coalesce(sum(b.basket_weight) filter(where d.commodity_index is not null),0),
      count(*) filter(where d.commodity_index is not null),coalesce(sum(d.observation_count),0),
      coalesce(sum(d.distinct_buyers),0),coalesce(sum(d.distinct_sellers),0),
      case when sum(b.basket_weight) filter(where d.commodity_index is not null)>0
        then sum(b.basket_weight*d.commodity_index) filter(where d.commodity_index is not null)
          / sum(b.basket_weight) filter(where d.commodity_index is not null) end
    into v_coverage,v_contributors,v_observations,v_buyers,v_sellers,v_value
    from public.mfpi_basket_config b left join public.mfpi_commodity_daily d
      on d.commodity_key=b.commodity_key and d.index_type=v_type and d.snapshot_date=v_day
    where b.is_active;

    if v_coverage=0 or v_value is null then v_status := 'UNPUBLISHED';
    elsif v_coverage<0.60 or v_contributors<3 then v_status := 'LOW_CONFIDENCE';
    elsif v_type='VERIFIED' and (v_observations<5 or v_buyers<3 or v_sellers<3) then v_status := 'LOW_CONFIDENCE';
    elsif v_type='INDICATIVE' and v_observations<3 then v_status := 'LOW_CONFIDENCE';
    else v_status := 'PUBLISHED';
    end if;

    insert into public.mfpi_global_daily
      (index_type,snapshot_date,index_value,status,basket_coverage,contributing_commodities,
       observation_count,distinct_buyers,distinct_sellers,computed_at)
    values (v_type,v_day,case when v_status='PUBLISHED' then v_value end,v_status,
      v_coverage,v_contributors,v_observations,v_buyers,v_sellers,pg_catalog.now())
    on conflict(index_type,snapshot_date) do update set
      index_value=excluded.index_value,status=excluded.status,basket_coverage=excluded.basket_coverage,
      contributing_commodities=excluded.contributing_commodities,observation_count=excluded.observation_count,
      distinct_buyers=excluded.distinct_buyers,distinct_sellers=excluded.distinct_sellers,
      computed_at=excluded.computed_at,methodology_version='MFPI-DUAL-1.0';
    v_rows := v_rows+1;
  end loop;
  return v_rows;
end;
$function$;

revoke all on function private.compute_mfpi_global_indices() from public,anon,authenticated;
grant execute on function private.compute_mfpi_global_indices() to service_role;
select private.compute_mfpi_global_indices();
