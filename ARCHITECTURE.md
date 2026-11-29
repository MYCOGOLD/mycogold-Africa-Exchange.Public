# MycoGold Africa Exchange — Core Architecture

Updated: 2026-11-29
Target branch: codex/production-hardening-2026-11-25

## 1. Current architecture boundaries

The repository currently contains two distinct order concepts. They must remain distinct until a deliberate product and data-model migration is designed.

### A. Listing-based buyer request workflow (existing application)

- `public.listings` is the advertised produce supply.
- `public.orders` records a buyer's request against one listing.
- The request trigger derives buyer, seller, unit price and total from authenticated identity and the listing.
- Listing row locks serialize requests and prevent aggregate active reservations from exceeding listed quantity.
- Current statuses are `requested`, `accepted`, `rejected`, and `cancelled`.
- This workflow is not a central limit order book and must not be represented as one.

### B. Limit-order matching engine (PR #7)

- C++20 receives a snapshot of active orders for one commodity, grade and market book.
- It sorts BUY and SELL orders, applies price-time priority, emits proposed fills and prevents self-trading.
- The Go service exposes the native matcher behind an HMAC-authenticated HTTP boundary.
- The engine is a deterministic computation component. It does not own persistence, balances, inventory, payments or settlement.
- The Next.js order workflow is not yet connected to this matcher.

### C. Double-entry ledger (new additive subsystem)

- `ledger_accounts`, `ledger_transactions` and `ledger_entries` form an accounting subsystem separate from the legacy MCG rewards ledger.
- `post_ledger_transaction` is restricted to service_role.
- Each committed transaction must have entries, balance per asset and use accounts whose asset matches the entry asset.
- KES uses two decimal places; MCG uses eight.
- Ledger rows are immutable; corrections require exact reversals.
- The ledger is not itself a wallet, payment processor, escrow provider or proof of external cash settlement.

## 2. Proposed authoritative execution boundary

Do not let the C++ engine write to PostgreSQL. Keep it stateless and deterministic.

A trusted server-side execution service should coordinate the following single database transaction:

1. Authenticate the initiating service/user and authorise the requested book operation.
2. Acquire a transaction-scoped lock for the exact commodity/grade/market book, and lock affected order and inventory/reservation rows in a deterministic order.
3. Load only active, authorised, unexpired orders and capture immutable order IDs, versions, sides, quantities, prices and book identity.
4. Call the C++ matcher with that snapshot. The matcher call is computation only; no external side effects.
5. Validate every proposed fill against the locked database snapshot:
   - buy and sell belong to the same exact book;
   - sides are opposite and traders differ;
   - both orders remain active, authorised and unexpired;
   - order versions match the snapshot;
   - execution price respects both limit prices and the maker-price rule;
   - aggregate fill quantity does not exceed either remaining quantity;
   - inventory and any buyer funds reservation are sufficient;
   - no duplicate fill or invalid order pair exists.
6. Insert execution batch and trade records with unique idempotency keys.
7. Update remaining order quantities/statuses and inventory/funds reservations.
8. Post balanced ledger entries for any accounting event that is actually due at this stage. Do not describe a match as a cash settlement.
9. Insert durable outbox events in the same database transaction.
10. Commit. Only after commit may an outbox worker publish notifications or downstream events.

If any validation or write fails, roll back the entire execution transaction. A retry with the same idempotency key and identical request returns the prior result; reuse with different content must fail.

## 3. Locking and concurrency

- Use PostgreSQL as the source of truth, not process-local mutexes.
- Lock the book and all affected rows in a stable sorted order to reduce deadlocks.
- Enforce remaining quantity and reservation invariants inside the transaction.
- Use optimistic order versions in addition to row locks so stale matcher proposals are rejected.
- Set transaction and statement timeouts.
- Retry only known transient serialization/deadlock errors, with bounded exponential backoff and jitter. Reuse the same idempotency key.
- Never blindly retry an operation whose commit outcome is unknown; resolve it by querying the idempotency record.

## 4. Data model to design before implementation

The current `orders` table is listing-request oriented. Do not overload it with exchange limit-order semantics.

Design separate tables (names provisional):
- `exchange_books`: unique commodity, grade, market and quote-asset identity.
- `exchange_orders`: trader, book, side, limit price, original/remaining quantity, time priority, status, expiry, version and idempotency key.
- `exchange_execution_batches`: request hash, book, snapshot metadata, idempotency key and commit status.
- `exchange_trades`: maker/taker order references, participants, execution price, quantity and execution timestamp.
- `inventory_reservations`: seller inventory held against active sell orders.
- `funds_reservations`: buyer funds held against active buy orders, if the product supports prepaid/reserved funds.
- `transactional_outbox`: event type, aggregate ID, payload, attempt count, next attempt, published timestamp and dead-letter state.

Final schema must be reconciled with the existing listings, profiles, KYC, delivery, payment and ledger tables before a migration is written.

## 5. Financial and payment state model

Keep these concepts separate:
- order accepted;
- order matched;
- trade executed;
- payment initiated;
- payment confirmed by provider;
- funds safeguarded/held by an authorised partner;
- delivery confirmed;
- settlement released;
- refund or dispute.

Daraja callbacks are external, duplicate-prone and untrusted until verified. Validate provider signatures/credentials as applicable, deduplicate provider event IDs, persist raw event metadata safely, process idempotently and reconcile against provider statements. Never mark funds settled solely because a browser says payment succeeded.

A regulated escrow or safeguarding arrangement requires an appropriately authorised provider and Kenyan legal/regulatory review. A database ledger cannot substitute for this.

## 6. Testing gates before enabling matching

### Matcher unit/property tests
- price-time ordering;
- partial and multiple fills;
- exact limit-price boundaries;
- expired orders;
- same-trader prevention;
- mixed-book rejection;
- duplicate IDs and priority sequences;
- integer overflow boundaries;
- deterministic results for identical input.

### Database integration/concurrency tests
- two buyers competing for the same inventory;
- simultaneous fills against one order;
- duplicate idempotency key, same payload;
- duplicate idempotency key, different payload;
- stale order version;
- insufficient inventory/funds reservation;
- cancellation racing with execution;
- expiry racing with execution;
- deadlock/serialization retry;
- forced failure midway through posting, proving full rollback;
- outbox event exists if and only if the transaction committed;
- ledger entries balance per asset and exact reversal is enforced.

### Operational tests
- malformed/oversized payloads;
- invalid and replayed HMAC requests;
- gateway saturation and bounded concurrency;
- process shutdown during request;
- database outage and recovery;
- outbox retries and dead-letter replay;
- backup restore and ledger reconciliation.

## 7. Performance measurement

Benchmark the C++ matcher separately from end-to-end execution. Record:
- order count and distribution;
- compiler/build flags and hardware;
- p50, p95 and p99 latency;
- throughput;
- allocation/peak memory;
- fill count;
- deterministic seed/input fixture.

End-to-end metrics must include database lock wait, transaction duration, rows touched, retries, outbox lag and API latency. Do not claim low latency or high throughput without reproducible measurements.

## 8. Current release status

The codebase is under active development. PR #7 contains the native matching engine, Go gateway and ledger migration, but local full-suite verification has not been demonstrated in this audit. The application order workflow is not yet wired to the matcher. Do not enable real-money matching, escrow or settlement until all relevant tests, security review, payment-provider arrangements and operational controls are complete.


## 9. Schema implementation checkpoint

Migration `20261129090000_create_exchange_execution_schema.sql` introduces isolated limit-order-book tables for books, exchange orders, execution batches, trades, inventory/funds reservations and a transactional outbox. It leaves the existing listing-based `public.orders` workflow unchanged. Books default to disabled and the new tables have no client-role grants. This is scaffolding only: database RPCs, matcher integration, ledger posting and settlement are not implemented. Cross-table execution invariants must be enforced by the authoritative transaction and tested against PostgreSQL before activation.


## 10. Phase 4 reconciliation findings and activation blockers

Inspection of the existing migrations confirms that the listing-based order-request trigger locks a listing row and sums quantities in `public.orders` with status `requested` or `accepted`. It does not account for rows in `exchange_inventory_reservations`. Until both paths share one authoritative reservation mechanism, a listing-backed exchange sell order could double-reserve inventory. The exchange inventory reservation table is therefore scaffolding only and must not be used to promise inventory availability.

The KES/MCG double-entry ledger is an accounting journal, not proof of a spendable buyer wallet, cleared deposit, safeguarded funds or escrow. The inspected migrations do not establish an authoritative available-KES balance or a regulated funds-holding provider. The exchange funds reservation table is not evidence that funds have been reserved. Do not enable funded buy orders or describe funds as held until that authority and lifecycle are specified and verified.

Before submit/cancel RPC implementation, define:
- one inventory reservation authority spanning legacy buyer requests and exchange sell orders, including partial fill, cancellation, expiry and listing suspension;
- commodity-specific units, quantity increments and price ticks from the actual catalog/listing model;
- buyer-order funding semantics and the source of truth for cleared, spendable KES;
- seller/listing ownership and verification rules at order submission and execution.

Then implement submit/cancel RPCs with authenticated ownership, request-hash idempotency, deterministic row locking, order versioning and concurrency tests. Match-batch commit follows only after these invariants exist. No RPC or migration was added in Phase 4; no SQL test or live database operation was performed.


## 11. Phase 5 — order-contract reconciliation

The current TypeScript and C++ contract uses integer KES cents per kilogram and integer grams. The SQL exchange schema uses generic numeric price/quantity fields and timestamp-based priority. The matcher expects a positive integer priority sequence, so timestamp alone is not a sufficient database priority key. The catalog currently stores category/variety labels but does not establish canonical trading units, grade taxonomy, lot sizes, quantity increments or price ticks. The API boundary also uses uppercase BUY/SELL while SQL stores lowercase values; a trusted adapter must normalise this explicitly.

A read-only script, supabase/audit_exchange_readiness.sql, was added to collect live schema, catalog, listing, reservation, RLS and grant evidence. Its exchange-specific sections require the Phase 3 exchange tables to exist; run the existence/column checks first and skip those sections if the migration has not been applied. The script has not been run against Supabase.

Do not implement exchange order RPCs against guessed unit semantics or priority behavior. The next input needed is the actual audit output from the target database, followed by a documented commodity contract and shared inventory reservation design. No production schema or data was changed in this phase.


## 12. Phase 6 — audit execution safety

The readiness audit is now split by schema dependency. `supabase/audit_exchange_readiness.sql` uses PostgreSQL catalog views to inspect relation presence, columns, constraints, RLS, grants and relevant security-definer functions without directly selecting from optional application or exchange tables. It is suitable as the first diagnostic script even when the Phase 3 exchange migration has not been applied.

`supabase/audit_exchange_execution_readiness.sql` contains the data-level catalog, listing, reservation and exchange-book/order queries. It requires `public.listings`, `public.orders`, `public.product_catalog` and the Phase 3 exchange tables for its full contents. Confirm prerequisites from the baseline audit before running it.

Both scripts are read-only. They have been committed to the repository but have not been executed against the target Supabase project. No live database state has been verified or changed in this phase.

## 13. Phase 7 — matcher contract test coverage

The C++ matcher tests now include boundary cases for maximum positive int64 price/quantity values, whitespace-only identity, invalid side enum, zero matching timestamp, mixed grade and commodity books, and expiry at the exact matching-time boundary. Existing coverage already exercises price-time ordering, partial fills, maker-price behavior, expired orders, self-trade prevention, duplicate IDs/sequences, source row versions and deterministic repeatability.

The matcher implementation was not changed in this phase. Tests were committed but have not been compiled or executed in this remote repository session. Run `npm run engine:test` locally and record the compiler, CMake/CTest output and exit status.

A unique monotonic database priority sequence remains a prerequisite. The C++ matcher correctly rejects duplicate priority values in one snapshot; a timestamp or deterministic tie-breaker must not be used as a substitute for the database assigning unique priority at order acceptance.

## 11. Matcher validation coverage checkpoint

The C++ order-book test source now explicitly covers malformed whitespace-only identity, invalid side enum, non-positive matching time, maximum positive int64 price and quantity, exact expiry boundary, and rejection of mixed commodity or grade snapshots. These tests are committed but have not yet been compiled or executed in this session. The matcher remains a stateless proposal engine; these tests do not establish database execution safety or production readiness.
