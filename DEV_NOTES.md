# MycoGold Africa Exchange — Development Notes

Updated: 2026-11-29
Branch: codex/production-hardening-2026-11-25
Pull request: #7 (draft; do not merge until verification gates pass)

## Current audit

- PR #7 contains a substantial native C++20 matching-engine foundation, a Go/cgo HTTP gateway, TypeScript order contracts, AI adapter work, local CI scripts, and a Supabase double-entry ledger migration.
- The PR description explicitly states that the Next.js order workflow does not yet call the Go matcher. The matcher has no database access and cannot create authoritative trades.
- The PR description explicitly states that the full local CMake/CTest, Go cgo, go vet, Docker, TypeScript, npm and Next.js build verification has not yet been completed.
- The latest reported hosted Vercel checks failed with a build-rate-limit / upgrade restriction. This is an external plan limitation, not evidence of a source-code defect.
- The repository branch did not contain DEV_NOTES.md or ARCHITECTURE.md at the time of this audit.

## Critical engineering invariants

1. A match proposal is not an executed trade, payment, settlement or ledger posting.
2. The database transaction must own the authoritative execution boundary.
3. Lock exchange-book and shared inventory reservation rows in a deterministic order.
4. Load only authorised, current, unexpired, single-book orders.
5. Revalidate matcher output against current order versions, sides, status, expiry, maker price, self-trade rules and aggregate quantities.
6. Atomically persist trades, reservation/remaining-quantity changes, version increments, idempotency records and outbox events.
7. Roll back the complete execution batch on any stale or invalid proposal.
8. Use a balanced double-entry ledger; do not permit cross-asset balancing or unbalanced committed transactions.
9. Treat M-PESA/Daraja callbacks as untrusted, duplicate-prone external events. Verify authenticity, deduplicate by provider reference/idempotency key, and reconcile asynchronously.
10. Do not describe the exchange as production-ready until integration, security, load and recovery tests pass.

## Verification commands

Run from a complete local checkout with the documented toolchain:

- `npm ci`
- `npm run check:safety`
- `npm run typecheck`
- `npm test`
- `npm run engine:test`
- `npm run matcher:test`
- `npm run docker:build`
- `npm run build`
- `npm run ci:local:offline`

Record exact command, toolchain versions, exit status and relevant logs. A command not run must remain marked NOT RUN; never infer success from configuration or source inspection.

## Resilience / external-tier limitations

- [TODO: PROD_UPGRADE] Vercel hosted build checks currently report a build-rate-limit / upgrade restriction. Keep local verification independent of hosted CI and retry hosted deployment only when quota/plan permits.
- [TODO: PROD_UPGRADE] Confirm production Supabase compute, backup/PITR, connection limits and database observability before enabling financial execution.
- [TODO: PROD_UPGRADE] Obtain an authorised payment/escrow/settlement partner and confirm Kenyan regulatory, safeguarding, reconciliation and dispute requirements before holding or releasing customer funds.
- [TODO: PROD_UPGRADE] Select a commercial weather-data licence before using non-free weather data in a commercial product.

## Next implementation priorities

### P0 — Verification baseline
- Run the complete local CI script on a clean checkout.
- Resolve every compile, type, test, lint and container failure before adding features.
- Capture deterministic benchmark baselines for order-book workloads (small, medium and maximum accepted book sizes); report p50/p95/p99 and throughput, not only a single timing.

### P1 — Authoritative execution transaction
- Design a PostgreSQL RPC/transaction for match-batch commit with deterministic row locking, idempotency and rollback.
- Keep the existing buyer-request workflow separate from the limit-order book.
- Add concurrency tests for simultaneous fills, duplicate retries, stale snapshots, partial fills, insufficient reservations and self-trade prevention.
- Use a transactional outbox for post-commit notifications/events; never publish an event before commit.

### P2 — Ledger integrity
- Review migration trigger behavior for INSERT/UPDATE/DELETE and deferred constraints.
- Verify empty transactions, mixed assets, rounding/precision, reversal linkage, account ownership, permissions/RLS and idempotency under concurrent calls.
- Add property-based or generated tests proving every committed transaction balances per asset.

### P3 — Operational resilience
- Add correlation IDs and structured JSON logs at API/service boundaries.
- Add readiness/liveness health semantics and bounded request/concurrency limits.
- Add retry with exponential backoff and jitter plus a durable dead-letter/replay path for asynchronous external events.
- Add reconciliation and anomaly checks for stuck transactions and ledger imbalances.

## Scope discipline

Do not add arbitrary AI, blockchain, token, or quantum claims to the core. Optimise only after profiling. Keep money in integer minor units (KES cents) at boundaries and use explicit precision rules for any non-fiat commodity units. External integrations must be behind typed interfaces with deterministic local test doubles.


## Phase 2 audit — order execution boundary (2026-11-29)

- Confirmed the existing `public.orders` table is a listing-based buyer-request workflow, not a central limit order book. It has request/accept/reject/cancel states and listing-level reservation serialization.
- Confirmed PR #7's C++ matcher is a stateless match-proposal component; the Go gateway wraps it but does not persist authoritative trades or ledger movements.
- Confirmed the Next.js buyer-request workflow is not yet connected to the Go matcher. Do not wire it by simply forwarding existing `orders` rows: the semantics differ.
- Added `ARCHITECTURE.md` defining the proposed database-owned execution transaction, row-lock/version checks, reservations, idempotency, ledger boundary, transactional outbox, payment state separation and verification gates.
- No financial execution code or production migration was changed in this phase. This is intentional: schema and transaction semantics must be reconciled with existing listings, order requests, KYC, delivery and payment flows before adding authoritative trade tables.
- Required next implementation: design a separate exchange limit-order schema and database RPC/transaction; add integration tests for concurrency, stale snapshots, duplicate retries, rollback, inventory/funds reservations and ledger balancing before enabling any real-money path.
- Full local C++/Go/TypeScript/Next.js/Supabase integration test suite remains NOT RUN in this remote repository-only session.


## Phase 3 — isolated exchange schema (2026-11-29)

- Added additive migration `20261129090000_create_exchange_execution_schema.sql`.
- Added separate `exchange_books`, `exchange_orders`, `exchange_execution_batches`, `exchange_trades`, `exchange_inventory_reservations`, `exchange_funds_reservations` and `transactional_outbox` tables.
- Existing listing-based `public.orders` was not altered. No existing production order path is redirected.
- New book rows are disabled by default. All new tables have RLS enabled and no grants for anon/authenticated; service-role-only access is a temporary safety boundary, not permission to expose service-role credentials.
- Migration does not add order submission RPC, matcher integration, funds movement, ledger posting or settlement. Those remain unimplemented.
- Cross-table invariants (same-book order pairing, participant/side consistency, aggregate remaining quantity, reservation totals, execution price versus limit prices) require enforcement in the forthcoming database execution RPC and/or additional constraints/triggers.
- Verification: migration was authored and committed remotely but was NOT applied to Supabase/PostgreSQL and was NOT tested. No local test/build was run in this remote-only session.

### Next P0 gates
1. Add SQL integration tests using a disposable local PostgreSQL/Supabase instance.
2. Implement atomic submit/cancel RPCs with idempotency and row locking.
3. Implement commit-match-batch RPC validating fills against locked order versions and reservations, writing trades/order updates/ledger/outbox atomically.
4. Add concurrency and rollback tests before enabling any book.
