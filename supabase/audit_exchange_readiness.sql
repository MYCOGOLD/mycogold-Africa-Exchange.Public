-- MycoGold baseline schema/security audit (READ ONLY)
-- Safe to run before the Phase 3 exchange migration exists.
-- Does not assume that listings, orders, product_catalog or exchange tables exist.

-- 1. Presence of relevant relations.
select expected.table_name,
       to_regclass(format('public.%I', expected.table_name)) is not null as exists
from (values
  ('listings'), ('orders'), ('product_catalog'),
  ('exchange_books'), ('exchange_orders'),
  ('exchange_inventory_reservations'), ('exchange_funds_reservations'),
  ('ledger_accounts'), ('ledger_transactions'), ('ledger_entries')
) as expected(table_name)
order by expected.table_name;

-- 2. Actual columns and SQL types for whichever relations exist.
select table_name, ordinal_position, column_name, data_type, udt_name,
       numeric_precision, numeric_scale, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in (
    'listings','orders','product_catalog','exchange_books','exchange_orders',
    'exchange_inventory_reservations','exchange_funds_reservations',
    'ledger_accounts','ledger_transactions','ledger_entries'
  )
order by table_name, ordinal_position;

-- 3. Constraints/FKs/checks for whichever relations exist.
select tc.table_name, tc.constraint_name, tc.constraint_type,
       kcu.column_name, ccu.table_name as referenced_table,
       ccu.column_name as referenced_column, cc.check_clause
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
    'listings','orders','product_catalog','exchange_books','exchange_orders',
    'exchange_inventory_reservations','exchange_funds_reservations'
  )
order by tc.table_name, tc.constraint_type, tc.constraint_name;

-- 4. RLS state and grants for whichever relevant tables exist.
select c.relname as table_name, c.relrowsecurity as rls_enabled,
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
    'listings','orders','exchange_books','exchange_orders',
    'exchange_inventory_reservations','exchange_funds_reservations',
    'ledger_accounts','ledger_transactions','ledger_entries'
  )
  and grantee in ('anon','authenticated','service_role')
order by table_name, grantee, privilege_type;

-- 5. Security-definer functions potentially involved in order/listing/exchange/ledger.
select p.proname as function_name,
       pg_get_function_identity_arguments(p.oid) as arguments,
       pg_get_userbyid(p.proowner) as owner,
       p.prosecdef as security_definer,
       p.proconfig as function_settings
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prosecdef
  and (p.proname ilike '%order%' or p.proname ilike '%listing%'
       or p.proname ilike '%exchange%' or p.proname ilike '%ledger%')
order by p.proname;
