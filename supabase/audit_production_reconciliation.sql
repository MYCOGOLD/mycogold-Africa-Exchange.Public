-- MycoGold Africa Exchange production schema reconciliation audit.
-- READ ONLY: every statement below is SELECT-only. Do not use this file as a migration.
-- Run against the intended project and retain the complete output for review.

-- 1. Migration history and database version.
select
  current_setting('server_version') as postgres_version,
  max(version) as latest_recorded_migration,
  count(*) as recorded_migration_count
from supabase_migrations.schema_migrations;

-- 2. Presence of relations expected by later repository migrations.
select
  relation_name,
  to_regclass(relation_name) is not null as exists
from (values
  ('public.product_catalog'),
  ('public.mcg_tokenomics'),
  ('public.public_listings'),
  ('public.ledger_accounts'),
  ('public.ledger_transactions'),
  ('public.ledger_entries'),
  ('public.exchange_books'),
  ('public.exchange_orders'),
  ('public.exchange_trades'),
  ('public.transactional_outbox'),
  ('public.verified_trades'),
  ('public.mcg_reward_events')
) as expected(relation_name)
order by relation_name;

-- 3. Product-catalog shape, constraints and category distribution.
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'product_catalog'
order by ordinal_position;

select conname, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid = 'public.product_catalog'::regclass
order by conname;

select category, count(*)::bigint as row_count
from public.product_catalog
group by category
order by category;

-- Categories not admitted by the November 12 expansion migration.
select category, variety
from public.product_catalog
where category not in (
  'Mushroom', 'Potatoes', 'Onions', 'Kales', 'Cabbage',
  'Cereals', 'Beef', 'Tomato', 'Carrot', 'Spinach'
)
order by category, variety;

-- 4. Listing columns needed by the GPS/storage migration.
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'listings'
  and column_name in (
    'seller_id', 'photo_path', 'status', 'latitude', 'longitude'
  )
order by column_name;

-- 5. RLS posture for public tables and policies on sensitive tables.
select
  count(*) filter (where c.relrowsecurity) as rls_enabled_tables,
  count(*) filter (where not c.relrowsecurity) as rls_disabled_tables
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind in ('r', 'p');

select
  tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('admins', 'listings', 'product_catalog')
order by tablename, policyname;

-- 6. Privileged function search_path posture.
select
  p.proname,
  pg_get_function_identity_arguments(p.oid) as identity_arguments,
  p.prosecdef as security_definer,
  p.proconfig as function_configuration
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'compute_mfpi_daily',
    'award_mcg',
    'verify_trade_and_reward',
    'award_mcg_v2'
  )
order by p.proname, identity_arguments;

-- 7. Preconditions used by the MCG reward hardening migration.
select
  to_regclass('public.verified_trades') is not null as verified_trades_exists,
  to_regclass('public.mcg_ledger') is not null as mcg_ledger_exists,
  to_regclass('public.mcg_balances') is not null as mcg_balances_exists,
  to_regprocedure('extensions.digest(bytea,text)') is not null as extensions_digest_available,
  exists (
    select 1
    from pg_catalog.pg_index i
    join pg_catalog.pg_class t on t.oid = i.indrelid
    join pg_catalog.pg_namespace n on n.oid = t.relnamespace
    join pg_catalog.pg_attribute a
      on a.attrelid = t.oid
     and a.attname = 'user_id'
     and not a.attisdropped
    where n.nspname = 'public'
      and t.relname = 'mcg_balances'
      and i.indisunique
      and i.indisvalid
      and i.indnkeyatts = 1
      and i.indkey[0] = a.attnum
  ) as mcg_balances_user_id_unique;

-- 8. View security mode for the existing MCG tokenomics view.
select
  c.relname,
  c.reloptions
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname = 'mcg_tokenomics'
  and c.relkind = 'v';
