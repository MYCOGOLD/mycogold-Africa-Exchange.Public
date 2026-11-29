-- MycoGold Exchange readiness audit (READ ONLY)
-- Run in Supabase SQL Editor. This script does not mutate schema, data or grants.
-- It reports actual schema facts needed before implementing exchange RPCs.

-- 1. Confirm which relevant tables exist.
select
  table_name,
  to_regclass(format('public.%I', table_name)) is not null as exists
from (values
  ('listings'),
  ('orders'),
  ('product_catalog'),
  ('exchange_books'),
  ('exchange_orders'),
  ('exchange_inventory_reservations'),
  ('exchange_funds_reservations'),
  ('ledger_accounts'),
  ('ledger_transactions'),
  ('ledger_entries')
) as expected(table_name)
order by table_name;

-- 2. Inspect actual listing/catalog/order columns and SQL types.
select
  table_name,
  ordinal_position,
  column_name,
  data_type,
  udt_name,
  numeric_precision,
  numeric_scale,
  is_nullable,
  column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in (
    'listings',
    'orders',
    'product_catalog',
    'exchange_books',
    'exchange_orders',
    'exchange_inventory_reservations',
    'exchange_funds_reservations',
    'ledger_accounts',
    'ledger_transactions',
    'ledger_entries'
  )
order by table_name, ordinal_position;

-- 3. Inspect constraints and foreign-key relationships.
select
  tc.table_name,
  tc.constraint_name,
  tc.constraint_type,
  kcu.column_name,
  ccu.table_name as referenced_table,
  ccu.column_name as referenced_column,
  cc.check_clause
from information_schema.table_constraints tc
left join information_schema.key_column_usage kcu
  on tc.constraint_schema = kcu.constraint_schema
 and tc.constraint_name = kcu.constraint_name
 and tc.table_name = kcu.table_name
left join information_schema.constraint_column_usage ccu
  on tc.constraint_schema = ccu.constraint_schema
 and tc.constraint_name = ccu.constraint_name
left join information_schema.check_constraints cc
  on tc.constraint_schema = cc.constraint_schema
 and tc.constraint_name = cc.constraint_name
where tc.constraint_schema = 'public'
  and tc.table_name in (
    'listings',
    'orders',
    'product_catalog',
    'exchange_books',
    'exchange_orders',
    'exchange_inventory_reservations',
    'exchange_funds_reservations'
  )
order by tc.table_name, tc.constraint_type, tc.constraint_name;

-- 4. Inspect product categories/varieties. These are labels, not proof of
-- standard units, grades, weights, packaging or price increments.
select category, variety, count(*) as catalog_rows
from public.product_catalog
group by category, variety
order by category, variety;

-- 5. Inspect listing examples without exposing seller contact or user IDs.
-- Review price and quantity distributions to determine whether existing
-- listing values are consistently kg, grams, bags, punnets, crates or pieces.
select
  category,
  product,
  count(*) as listing_count,
  min(price) as min_price,
  max(price) as max_price,
  min(quantity) as min_quantity,
  max(quantity) as max_quantity,
  count(*) filter (where status = 'active') as active_count
from public.listings
group by category, product
order by category, product;

-- 6. Compare legacy requested/accepted quantity reservations with exchange
-- inventory holds, grouped by listing. If exchange tables are not migrated,
-- run the existence check in section 1 first and skip this query.
select
  l.id as listing_id,
  l.category,
  l.product,
  l.quantity as advertised_quantity,
  coalesce(legacy.reserved_quantity, 0) as legacy_reserved_quantity,
  coalesce(exchange.reserved_quantity, 0) as exchange_reserved_quantity,
  coalesce(legacy.reserved_quantity, 0)
    + coalesce(exchange.reserved_quantity, 0) as combined_reserved_quantity,
  l.quantity - (
    coalesce(legacy.reserved_quantity, 0)
    + coalesce(exchange.reserved_quantity, 0)
  ) as apparent_unreserved_quantity
from public.listings l
left join lateral (
  select sum(o.quantity) as reserved_quantity
  from public.orders o
  where o.listing_id = l.id
    and o.status in ('requested', 'accepted')
) legacy on true
left join lateral (
  select sum(r.remaining_quantity) as reserved_quantity
  from public.exchange_inventory_reservations r
  where r.listing_id = l.id
    and r.status = 'active'
) exchange on true
where coalesce(legacy.reserved_quantity, 0) > 0
   or coalesce(exchange.reserved_quantity, 0) > 0
order by l.id;

-- 7. Inspect current exchange books and status distribution, if migrated.
select commodity_code, grade_code, market_code, quote_asset, is_enabled
from public.exchange_books
order by commodity_code, grade_code, market_code;

select status, count(*) as order_count
from public.exchange_orders
group by status
order by status;

-- 8. Inspect RLS and effective grants on exchange and financial tables.
select
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in (
    'listings','orders','exchange_books','exchange_orders',
    'exchange_inventory_reservations','exchange_funds_reservations',
    'ledger_accounts','ledger_transactions','ledger_entries'
  )
order by c.relname;

select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in (
    'exchange_books','exchange_orders','exchange_inventory_reservations',
    'exchange_funds_reservations','ledger_accounts','ledger_transactions',
    'ledger_entries'
  )
  and grantee in ('anon','authenticated','service_role')
order by table_name, grantee, privilege_type;

-- 9. Inspect security-definer functions touching order, listing, exchange or
-- ledger concepts. Review definitions before relying on them from an RPC.
select
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as arguments,
  pg_get_userbyid(p.proowner) as owner,
  p.prosecdef as security_definer,
  p.proconfig as function_settings
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prosecdef
  and (
    p.proname ilike '%order%'
    or p.proname ilike '%listing%'
    or p.proname ilike '%exchange%'
    or p.proname ilike '%ledger%'
  )
order by p.proname;
