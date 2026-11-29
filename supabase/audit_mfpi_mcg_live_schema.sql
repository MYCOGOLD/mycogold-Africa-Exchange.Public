-- READ-ONLY live schema audit for MFPI + MCG.
-- Safe when optional tables are absent: all queries read PostgreSQL catalogs.
-- Run in Supabase SQL Editor using a role that can inspect schema metadata.
-- Do not paste secrets or personal trade data into issue trackers.

-- 1) Presence, relation kind, RLS and replica identity.
select
  n.nspname as schema_name,
  c.relname as relation_name,
  c.relkind as relation_kind,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as rls_forced,
  c.relreplident as replica_identity
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in (
    'verified_trades', 'mfpi_daily', 'mfpi_snapshots',
    'mcg_ledger', 'mcg_balances', 'mcg_tokenomics',
    'mcg_reward_events', 'profiles', 'orders', 'listings'
  )
order by c.relname;

-- 2) Actual columns, types, defaults, nullability and generated/identity properties.
select
  table_name,
  ordinal_position,
  column_name,
  data_type,
  udt_schema,
  udt_name,
  is_nullable,
  column_default,
  is_identity,
  identity_generation,
  is_generated
from information_schema.columns
where table_schema = 'public'
  and table_name in (
    'verified_trades', 'mfpi_daily', 'mfpi_snapshots',
    'mcg_ledger', 'mcg_balances', 'mcg_tokenomics',
    'mcg_reward_events', 'profiles', 'orders', 'listings'
  )
order by table_name, ordinal_position;

-- 3) Constraints, including foreign keys and unique/idempotency constraints.
select
  n.nspname as schema_name,
  t.relname as table_name,
  con.conname as constraint_name,
  con.contype as constraint_type,
  pg_catalog.pg_get_constraintdef(con.oid, true) as definition,
  con.convalidated as validated
from pg_catalog.pg_constraint con
join pg_catalog.pg_class t on t.oid = con.conrelid
join pg_catalog.pg_namespace n on n.oid = t.relnamespace
where n.nspname = 'public'
  and t.relname in (
    'verified_trades', 'mfpi_daily', 'mfpi_snapshots',
    'mcg_ledger', 'mcg_balances', 'mcg_reward_events'
  )
order by t.relname, con.contype, con.conname;

-- 4) Index definitions, uniqueness and predicates.
select
  schemaname,
  tablename,
  indexname,
  indexdef
from pg_catalog.pg_indexes
where schemaname = 'public'
  and tablename in (
    'verified_trades', 'mfpi_daily', 'mfpi_snapshots',
    'mcg_ledger', 'mcg_balances', 'mcg_reward_events'
  )
order by tablename, indexname;

-- 5) RLS policies and their predicates.
select
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
from pg_catalog.pg_policies
where schemaname = 'public'
  and tablename in (
    'verified_trades', 'mfpi_daily', 'mfpi_snapshots',
    'mcg_ledger', 'mcg_balances', 'mcg_reward_events'
  )
order by tablename, policyname;

-- 6) Function signatures, security mode, pinned search_path and definitions.
select
  n.nspname as schema_name,
  p.proname as function_name,
  pg_catalog.pg_get_function_identity_arguments(p.oid) as identity_arguments,
  pg_catalog.pg_get_function_result(p.oid) as return_type,
  p.prosecdef as security_definer,
  p.proconfig as function_settings,
  pg_catalog.pg_get_userbyid(p.proowner) as owner,
  pg_catalog.pg_get_functiondef(p.oid) as definition
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'compute_mfpi_daily', 'verify_trade_and_reward',
    'award_mcg', 'award_mcg_v2', 'get_public_mcg_tokenomics'
  )
order by p.proname, identity_arguments;

-- 7) Effective function EXECUTE grants.
select
  n.nspname as schema_name,
  p.proname as function_name,
  pg_catalog.pg_get_function_identity_arguments(p.oid) as identity_arguments,
  coalesce(grantee.rolname, 'PUBLIC') as grantee,
  privilege_type,
  is_grantable
from information_schema.routine_privileges rp
join pg_catalog.pg_namespace n on n.nspname = rp.routine_schema
join pg_catalog.pg_proc p
  on p.pronamespace = n.oid
 and p.proname = rp.routine_name
 and pg_catalog.pg_get_function_identity_arguments(p.oid) = rp.specific_name::text
left join pg_catalog.pg_roles grantee on grantee.rolname = rp.grantee
where rp.routine_schema = 'public'
  and rp.routine_name in (
    'compute_mfpi_daily', 'verify_trade_and_reward',
    'award_mcg', 'award_mcg_v2', 'get_public_mcg_tokenomics'
  )
order by function_name, identity_arguments, grantee;

-- 8) Extensions relevant to hashing and cryptographic checks.
select
  e.extname,
  e.extversion,
  n.nspname as extension_schema
from pg_catalog.pg_extension e
join pg_catalog.pg_namespace n on n.oid = e.extnamespace
where e.extname in ('pgcrypto', 'uuid-ossp')
order by e.extname;

-- 9) Migration tracking table presence (Supabase CLI versions may differ).
select
  n.nspname as schema_name,
  c.relname as relation_name,
  c.relkind as relation_kind
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where c.relname = 'schema_migrations'
order by n.nspname;

-- This audit intentionally does not select user-level trade rows, balances,
-- reward history or secrets. Review returned schema/definitions before authoring
-- any production migration or enabling an issuance RPC.
