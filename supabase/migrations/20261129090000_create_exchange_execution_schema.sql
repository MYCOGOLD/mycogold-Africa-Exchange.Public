-- Separate limit-order-book schema. This does not alter the existing
-- listing-based public.orders workflow and does not execute or settle trades.
-- All writes are intentionally service-role only until the execution RPC and
-- its concurrency/security test suite are implemented.

create table public.exchange_books (
  id uuid primary key default gen_random_uuid(),
  commodity_code text not null check (commodity_code ~ '^[A-Z0-9_:-]{2,40}$'),
  grade_code text not null check (grade_code ~ '^[A-Z0-9_:-]{1,40}$'),
  market_code text not null check (market_code ~ '^[A-Z0-9_:-]{2,40}$'),
  quote_asset text not null check (quote_asset in ('KES')),
  is_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  unique (commodity_code, grade_code, market_code, quote_asset)
);

create table public.exchange_orders (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.exchange_books(id) on delete restrict,
  trader_id uuid not null references auth.users(id) on delete restrict,
  client_order_id text not null check (length(btrim(client_order_id)) between 8 and 128),
  side text not null check (side in ('buy','sell')),
  limit_price numeric(24,8) not null check (limit_price > 0),
  original_quantity numeric(24,8) not null check (original_quantity > 0),
  remaining_quantity numeric(24,8) not null,
  status text not null default 'open'
    check (status in ('open','partially_filled','filled','cancelled','expired','rejected')),
  version bigint not null default 1 check (version > 0),
  time_priority timestamptz not null default now(),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (trader_id, client_order_id),
  check (remaining_quantity >= 0 and remaining_quantity <= original_quantity),
  check ((status = 'filled' and remaining_quantity = 0)
      or (status <> 'filled' and remaining_quantity > 0))
);

create index exchange_orders_book_side_price_time_idx
  on public.exchange_orders(book_id, side, limit_price, time_priority, id)
  where status in ('open','partially_filled');
create index exchange_orders_trader_created_idx
  on public.exchange_orders(trader_id, created_at desc);

create table public.exchange_execution_batches (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.exchange_books(id) on delete restrict,
  idempotency_key text not null unique check (length(btrim(idempotency_key)) between 8 and 200),
  request_hash text not null check (request_hash ~ '^[a-f0-9]{64}$'),
  status text not null default 'committed' check (status in ('committed')),
  created_at timestamptz not null default now()
);

create table public.exchange_trades (
  id uuid primary key default gen_random_uuid(),
  execution_batch_id uuid not null references public.exchange_execution_batches(id) on delete restrict,
  book_id uuid not null references public.exchange_books(id) on delete restrict,
  buy_order_id uuid not null references public.exchange_orders(id) on delete restrict,
  sell_order_id uuid not null references public.exchange_orders(id) on delete restrict,
  buyer_id uuid not null references auth.users(id) on delete restrict,
  seller_id uuid not null references auth.users(id) on delete restrict,
  execution_price numeric(24,8) not null check (execution_price > 0),
  quantity numeric(24,8) not null check (quantity > 0),
  executed_at timestamptz not null default now(),
  check (buy_order_id <> sell_order_id),
  check (buyer_id <> seller_id)
);

create index exchange_trades_book_time_idx on public.exchange_trades(book_id, executed_at desc);
create index exchange_trades_batch_idx on public.exchange_trades(execution_batch_id);

-- Reservation rows are durable holds against available commodity inventory.
-- Their creation/release must occur inside the same DB transaction as order
-- state changes; this migration deliberately exposes no client write policy.
create table public.exchange_inventory_reservations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.exchange_orders(id) on delete restrict,
  seller_id uuid not null references auth.users(id) on delete restrict,
  listing_id uuid not null references public.listings(id) on delete restrict,
  original_quantity numeric(24,8) not null check (original_quantity > 0),
  remaining_quantity numeric(24,8) not null check (remaining_quantity >= 0),
  status text not null check (status in ('active','released','consumed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (remaining_quantity <= original_quantity),
  check ((status = 'active' and remaining_quantity > 0)
      or (status in ('released','consumed') and remaining_quantity = 0))
);

create table public.exchange_funds_reservations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.exchange_orders(id) on delete restrict,
  buyer_id uuid not null references auth.users(id) on delete restrict,
  asset_code text not null check (asset_code = 'KES'),
  original_amount numeric(24,2) not null check (original_amount > 0),
  remaining_amount numeric(24,2) not null check (remaining_amount >= 0),
  status text not null check (status in ('active','released','consumed')),
  provider_reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (remaining_amount <= original_amount),
  check ((status = 'active' and remaining_amount > 0)
      or (status in ('released','consumed') and remaining_amount = 0))
);

create table public.transactional_outbox (
  id bigint generated always as identity primary key,
  event_id uuid not null unique default gen_random_uuid(),
  aggregate_type text not null check (length(aggregate_type) between 1 and 80),
  aggregate_id uuid not null,
  event_type text not null check (length(event_type) between 1 and 120),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  next_attempt_at timestamptz not null default now(),
  published_at timestamptz,
  dead_lettered_at timestamptz,
  last_error_code text,
  created_at timestamptz not null default now(),
  check (published_at is null or dead_lettered_at is null)
);

create index transactional_outbox_pending_idx
  on public.transactional_outbox(next_attempt_at, id)
  where published_at is null and dead_lettered_at is null;

-- RLS plus no client grants: all access must pass through reviewed server-side
-- functions using service_role. Do not expose service_role credentials to clients.
alter table public.exchange_books enable row level security;
alter table public.exchange_orders enable row level security;
alter table public.exchange_execution_batches enable row level security;
alter table public.exchange_trades enable row level security;
alter table public.exchange_inventory_reservations enable row level security;
alter table public.exchange_funds_reservations enable row level security;
alter table public.transactional_outbox enable row level security;

revoke all on public.exchange_books, public.exchange_orders,
  public.exchange_execution_batches, public.exchange_trades,
  public.exchange_inventory_reservations, public.exchange_funds_reservations,
  public.transactional_outbox from public, anon, authenticated;

grant select, insert, update, delete on public.exchange_books,
  public.exchange_orders, public.exchange_execution_batches,
  public.exchange_trades, public.exchange_inventory_reservations,
  public.exchange_funds_reservations, public.transactional_outbox to service_role;
grant usage, select on sequence public.transactional_outbox_id_seq to service_role;

comment on table public.exchange_books is
  'Distinct limit-order books. Disabled by default until execution controls are verified.';
comment on table public.exchange_orders is
  'Limit orders for the native matcher; distinct from listing-based public.orders requests.';
comment on table public.exchange_execution_batches is
  'Idempotency and audit envelope for a database-committed match batch.';
comment on table public.exchange_trades is
  'Trade execution records; these do not imply payment, delivery or settlement.';
comment on table public.transactional_outbox is
  'Durable post-commit event queue. Publishers must claim rows with SKIP LOCKED.';
