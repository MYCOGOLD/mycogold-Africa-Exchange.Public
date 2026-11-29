-- Harden MCG reward issuance without rewriting the historic ledger.
-- Fail before changing schema if the live project does not match the
-- legacy relations/columns this additive function depends on.
do $preflight$
declare
  missing text[];
begin
  select array_agg(required.column_name)
    into missing
  from (values
    ('verified_trades', 'trade_id'),
    ('verified_trades', 'seller_id'),
    ('verified_trades', 'buyer_id'),
    ('mcg_ledger', 'id'),
    ('mcg_ledger', 'user_id'),
    ('mcg_ledger', 'amount'),
    ('mcg_ledger', 'reason'),
    ('mcg_ledger', 'trade_id'),
    ('mcg_ledger', 'entry_hash'),
    ('mcg_ledger', 'prev_hash'),
    ('mcg_ledger', 'created_at'),
    ('mcg_balances', 'user_id'),
    ('mcg_balances', 'balance'),
    ('mcg_balances', 'updated_at')
  ) as required(table_name, column_name)
  where not exists (
    select 1
    from information_schema.columns actual
    where actual.table_schema = 'public'
      and actual.table_name = required.table_name
      and actual.column_name = required.column_name
  );

  if missing is not null then
    raise exception 'MCG v2 migration blocked: required live columns missing: %',
      array_to_string(missing, ', ');
  end if;

  if pg_catalog.to_regprocedure('extensions.digest(bytea,text)') is null then
    raise exception 'MCG v2 migration blocked: pgcrypto digest(bytea,text) is not installed in schema extensions';
  end if;

  if not exists (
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
  ) then
    raise exception 'MCG v2 migration blocked: mcg_balances.user_id needs a valid single-column unique constraint/index';
  end if;
end;
$preflight$;

-- Only verified trade events are supported in this v2 function.
-- Apply only after reviewing the live schema and testing in a disposable database.

create table if not exists public.mcg_reward_events (
  id uuid primary key default gen_random_uuid(),
  source_event_key text not null unique,
  user_id uuid not null references auth.users(id) on delete restrict,
  trade_id text not null,
  reason text not null check (reason in ('DELIVERY', 'QUALITY', 'CONFIRM')),
  amount numeric(18, 4) not null check (amount > 0),
  policy_version text not null,
  ledger_entry_id uuid,
  created_at timestamptz not null default now(),
  constraint mcg_reward_events_source_key_length
    check (char_length(source_event_key) between 8 and 200),
  constraint mcg_reward_events_user_trade_reason_unique
    unique (user_id, trade_id, reason)
);

create index if not exists mcg_reward_events_user_created_idx
  on public.mcg_reward_events (user_id, created_at desc);

alter table public.mcg_reward_events enable row level security;
revoke all on public.mcg_reward_events from public, anon, authenticated;
grant select, insert, update on public.mcg_reward_events to service_role;

-- A unique source key makes retries safe. Advisory locks serialize the daily
-- cap per user and the legacy global hash-chain tip across concurrent issuers.
create or replace function public.award_mcg_v2(
  p_user_id uuid,
  p_reason text,
  p_trade_id text,
  p_source_event_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_amount numeric(18, 4);
  v_existing public.mcg_reward_events%rowtype;
  v_event_id uuid;
  v_ledger_id uuid;
  v_day_total numeric(18, 4);
  v_prev_hash text;
  v_new_hash text;
  v_now timestamptz;
  v_day_start timestamptz;
begin
  if p_user_id is null
    or p_trade_id is null or pg_catalog.btrim(p_trade_id) = ''
    or p_source_event_key is null
    or pg_catalog.char_length(pg_catalog.btrim(p_source_event_key)) < 8
    or pg_catalog.char_length(pg_catalog.btrim(p_source_event_key)) > 200 then
    raise exception 'Invalid MCG reward event identity';
  end if;

  -- Amounts are policy-derived; caller cannot choose the reward value.
  v_amount := case p_reason
    when 'DELIVERY' then 5
    when 'QUALITY' then 2
    when 'CONFIRM' then 1
    else null
  end;
  if v_amount is null then
    raise exception 'Unsupported MCG reward reason';
  end if;

  if not exists (
    select 1
    from public.verified_trades t
    where t.trade_id::text = p_trade_id
      and (t.seller_id = p_user_id or t.buyer_id = p_user_id)
  ) then
    raise exception 'Verified trade not found or user is not a trade participant';
  end if;

  -- Idempotency reservation. A concurrent retry waits on the unique key.
  insert into public.mcg_reward_events
    (source_event_key, user_id, trade_id, reason, amount, policy_version)
  values
    (pg_catalog.btrim(p_source_event_key), p_user_id, p_trade_id, p_reason, v_amount, 'MCG_REWARDS_V1')
  on conflict (source_event_key) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    select * into v_existing
    from public.mcg_reward_events
    where source_event_key = pg_catalog.btrim(p_source_event_key)
    for update;

    if v_existing.user_id <> p_user_id
      or v_existing.trade_id <> p_trade_id
      or v_existing.reason <> p_reason
      or v_existing.amount <> v_amount then
      raise exception 'MCG source event key already used for a different reward';
    end if;

    if v_existing.ledger_entry_id is null then
      raise exception 'Existing MCG reward event is incomplete; manual reconciliation required';
    end if;
    return v_existing.ledger_entry_id;
  end if;

  -- Serialize daily-cap checks for this user.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('mcg-user:' || p_user_id::text, 74192031)
  );

  -- Lock order is consistent: user cap first, then the global chain.
  -- Capture the timestamp only after both locks, so chain ordering follows
  -- the serialized append order rather than transaction start time.
  perform pg_catalog.pg_advisory_xact_lock(74192032, 1);
  v_now := pg_catalog.clock_timestamp();
  v_day_start := pg_catalog.date_trunc('day', v_now at time zone 'UTC') at time zone 'UTC';

  select coalesce(sum(l.amount), 0)
    into v_day_total
  from public.mcg_ledger l
  where l.user_id = p_user_id
    and l.created_at >= v_day_start
    and l.created_at < v_day_start + interval '1 day';

  if v_day_total + v_amount > 50 then
    raise exception 'Daily MCG cap 50 exceeded';
  end if;

  select l.entry_hash into v_prev_hash
  from public.mcg_ledger l
  order by l.created_at desc, l.id desc
  limit 1;

  v_prev_hash := coalesce(v_prev_hash, 'GENESIS');
  v_new_hash := pg_catalog.encode(
    extensions.digest(
      v_prev_hash || p_user_id::text || v_amount::text || p_reason
        || p_trade_id || v_now::text || p_source_event_key,
      'sha256'
    ),
    'hex'
  );

  insert into public.mcg_ledger
    (user_id, amount, reason, trade_id, entry_hash, prev_hash)
  values
    (p_user_id, v_amount, p_reason, p_trade_id, v_new_hash, v_prev_hash)
  returning id into v_ledger_id;

  insert into public.mcg_balances as current_balance (user_id, balance, updated_at)
  values (p_user_id, v_amount, v_now)
  on conflict (user_id) do update set
    balance = current_balance.balance + excluded.balance,
    updated_at = excluded.updated_at;

  update public.mcg_reward_events
  set ledger_entry_id = v_ledger_id
  where id = v_event_id;

  return v_ledger_id;
end;
$function$;

revoke all on function public.award_mcg_v2(uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.award_mcg_v2(uuid, text, text, text)
  to service_role;

comment on function public.award_mcg_v2(uuid, text, text, text) is
  'Idempotent, policy-derived MCG reward issuance for verified trade events. Service role only.';

comment on table public.mcg_reward_events is
  'Idempotency and audit mapping for MCG reward issuance v1. Does not replace the legacy MCG ledger.';
