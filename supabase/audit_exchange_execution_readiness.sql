-- MycoGold listing/catalog/exchange readiness audit (READ ONLY)
-- PREREQUISITES: public.listings, public.orders and public.product_catalog
-- must exist. Exchange-specific sections additionally require the Phase 3
-- migration 20261129090000_create_exchange_execution_schema.sql.
-- Run audit_exchange_readiness.sql first. If any prerequisite is absent,
-- do not run this script until the schema is available.

-- 1. Product taxonomy labels. These do not establish units, grades or ticks.
select category, variety, count(*) as catalog_rows
from public.product_catalog
group by category, variety
order by category, variety;

-- 2. Listing price/quantity distributions. Confirm units operationally;
-- values alone cannot prove whether quantities mean kg, grams, bags, punnets,
-- crates or pieces.
select category, product, count(*) as listing_count,
       min(price) as min_price, max(price) as max_price,
       min(quantity) as min_quantity, max(quantity) as max_quantity,
       count(*) filter (where status = 'active') as active_count
from public.listings
group by category, product
order by category, product;

-- 3. Exchange reservation totals versus legacy buyer-request reservations.
-- Requires Phase 3 exchange tables.
select l.id as listing_id, l.category, l.product,
       l.quantity as advertised_quantity,
       coalesce(legacy.reserved_quantity, 0) as legacy_reserved_quantity,
       coalesce(exchange.reserved_quantity, 0) as exchange_reserved_quantity,
       coalesce(legacy.reserved_quantity, 0)
         + coalesce(exchange.reserved_quantity, 0) as combined_reserved_quantity,
       l.quantity - (coalesce(legacy.reserved_quantity, 0)
         + coalesce(exchange.reserved_quantity, 0)) as apparent_unreserved_quantity
from public.listings l
left join lateral (
  select sum(o.quantity) as reserved_quantity
  from public.orders o
  where o.listing_id = l.id and o.status in ('requested', 'accepted')
) legacy on true
left join lateral (
  select sum(r.remaining_quantity) as reserved_quantity
  from public.exchange_inventory_reservations r
  where r.listing_id = l.id and r.status = 'active'
) exchange on true
where coalesce(legacy.reserved_quantity, 0) > 0
   or coalesce(exchange.reserved_quantity, 0) > 0
order by l.id;

-- 4. Exchange book/order state.
select commodity_code, grade_code, market_code, quote_asset, is_enabled
from public.exchange_books
order by commodity_code, grade_code, market_code;

select status, count(*) as order_count
from public.exchange_orders
group by status
order by status;
