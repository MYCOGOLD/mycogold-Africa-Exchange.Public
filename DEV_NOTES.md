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


## Phase 4 — pre-RPC schema reconciliation (2026-11-29)

Repository inspection of the existing migrations confirms:

- The current buyer-request path is authenticated-user initiated. `prepare_order_request()` derives buyer/seller/price from the listing and serializes reservations by locking the listing row; active `requested` and `accepted` orders count against listing quantity.
- The existing order terms are immutable after creation, with only the seller responding or buyer cancelling while status is `requested`.
- The double-entry ledger supports KES and MCG accounting entries and service-role posting, but this audit did not identify an authoritative spendable buyer-wallet balance, a funding/deposit workflow, or a safeguarded cash account/provider.
- The proposed exchange inventory reservation references `public.listings`, but the existing listing reservation calculation does not include `exchange_inventory_reservations`. A naive exchange sell-order RPC could therefore reserve the same produce already reserved by a buyer request (or another exchange order).
- The proposed funds reservation table is not connected to a verified wallet, available-balance calculation, deposit confirmation, payment provider or regulated safeguarding arrangement. A row in that table must not be treated as money held.
- The current exchange order model has fixed-point numeric fields, but commodity-specific quantity increments, unit semantics and price ticks are not yet established. Do not assume all produce uses the same unit/precision.

### Phase 4 decision

Do not add order-submit/cancel or match-commit RPCs yet. First resolve the shared inventory reservation model and the buyer-funds authority. This is a deliberate safety gate, not a pause in the project.

Required next work:
1. Define a single authoritative inventory availability/reservation function spanning listing requests and exchange sell orders, or migrate both workflows to one reservation ledger with a safe transition plan.
2. Inspect listing schema and product catalog to establish commodity unit, grade, lot size, price tick and quantity precision.
3. Define whether exchange buy orders are funded by prepayment through an authorised provider, a verified internal credit model, or are explicitly unfunded indications of interest. Do not label an unfunded order as a guaranteed executable buy.
4. Specify reservation lifecycle for partial fills, cancellation, expiry, listing suspension, seller ownership change and dispute.
5. Then implement submit/cancel RPCs with authenticated ownership, idempotency, row locks, optimistic versions and SQL concurrency tests.
6. Only after these pass, implement atomic match-batch commit and connect the C++ matcher as a proposal generator.

Verification: source migrations were inspected remotely. No new RPC or migration was written in this phase; no PostgreSQL instance was available or used, and no SQL tests were executed.


## Phase 5 — order-contract and schema audit (2026-11-29)

Further source inspection found a contract mismatch that must be resolved before RPC implementation:

- The TypeScript request contract and C++ matcher use integer KES cents per kilogram and integer grams.
- The exchange SQL schema currently stores price and quantity as generic numeric(24,8) values without an explicit unit contract.
- The SQL schema uses time_priority timestamptz; the C++ matcher requires a positive, unique integer priority sequence within the matching snapshot. Timestamp alone does not guarantee a unique, deterministic priority sequence.
- The product catalog contains category/variety labels but no canonical unit, grade, lot size, allowed quantity increment or price tick. The listing schema's actual unit semantics must be established from live data and business operations, not inferred from column names.
- The TypeScript and C++ contract uses uppercase BUY/SELL at the API boundary, while the database schema stores lowercase buy/sell. A trusted adapter must normalise and validate this boundary.

Added supabase/audit_exchange_readiness.sql, a read-only SQL audit intended to report table existence, actual columns/types, constraints, catalog labels, listing quantity/price distributions, reservation totals, exchange book/order state, RLS/grants and relevant security-definer functions. Sections querying exchange-specific tables require the Phase 3 migration to have been applied; run the existence/column checks first and skip exchange-only sections if those relations do not exist.

No application migration or RPC was added in this phase. The audit script was committed but not executed against Supabase. No database state was changed and no integration tests were run.

Next: obtain the audit output from the target Supabase project, define commodity-specific quantity/price units and a monotonic priority allocator, then design a shared inventory reservation authority and funding model. Only then implement submit/cancel RPCs.


## Phase 6 — safe audit separation (2026-11-29)

- Reworked `supabase/audit_exchange_readiness.sql` into a baseline audit that can run before the Phase 3 exchange tables exist. Its relation/column/constraint/RLS/grant/function checks are based on catalog views and do not directly query optional application tables.
- Added `supabase/audit_exchange_execution_readiness.sql` for product catalog/listing distributions and exchange reservation/book/order state. It documents its required base tables and Phase 3 migration prerequisite.
- This prevents the earlier script's exchange-specific direct references from aborting a baseline audit when the exchange migration is absent.
- Both scripts are read-only by inspection. Neither has been executed against the target Supabase database; live schema facts remain unknown. The exchange-specific script must only be run after confirming all documented prerequisites.
- Commits: baseline audit update `1da904aa2736744cca7997b0ba8975d760bbc7a9`; exchange audit `d111e200f33534bdd6db180815fe4b5c0c574208`.

Next: run the baseline audit in Supabase and preserve its complete output; run the exchange audit only if its prerequisites exist. Use the results to establish actual column semantics and reservation behavior before writing RPCs.

## Phase 7 — matcher contract test expansion (2026-11-29)

- Inspected the C++ matcher implementation and its existing test harness.
- Added test coverage for maximum positive int64 price/quantity values, whitespace-only identity, invalid enum side, zero matching timestamp, mixed grade books, mixed commodity books and expiry exactly at the matching-time boundary.
- The current matcher rejects duplicate order IDs and duplicate priority sequences within a snapshot, and validates positive price, quantity, expiry and row version. It sorts by price then unique sequence and emits maker price plus both source row versions.
- No matcher implementation behavior was changed in this phase; this was a test-only expansion.
- Verification status: tests were added remotely but have NOT been compiled or executed in this session. The full local CMake/CTest suite remains NOT RUN.
- Test commit: `5b9c979c521dbe34b1d03382320ab3f046cdcd83`.

Next: run `npm run engine:test` from a complete local checkout. Then add a database-backed priority allocator with a monotonic sequence scoped to the book; do not substitute a timestamp or rely on C++ tie-breaking to repair duplicate database priority values.

## Phase 8 — matcher boundary test reconciliation (2026-11-29)

- Re-inspected the actual committed C++ matcher test file and found that several boundary cases previously described as completed were absent from the branch.
- Added regression tests for whitespace-only order identity, invalid side enum, zero matching timestamp, maximum positive int64 price/quantity, expiry exactly at match time, mixed grade books and mixed commodity books.
- Test source commit: a719ed848ea1b4ab447f6479ec6ea4c31969cbc6.
- These are authored tests only. The C++ build and CTest suite have not been executed in this remote repository session; compilation and runtime outcomes remain unverified.
 

## 2026-11-29 engineering continuation

- Added `supabase/audit_mfpi_mcg_live_schema.sql`, a catalog-only live audit that remains safe when optional MFPI/MCG relations are absent.
- Corrected the MCG v2 event map with unique `(user_id, trade_id, reason)` enforcement in addition to unique source event keys.
- Extended static production safety checks to require the per-user/trade/reason uniqueness constraint.
- No SQL migration was applied, no live data was accessed or modified, and no test suite was executed in this session.


## 2026-11-29 continuation — input validation and migration preflight

- MFPI dimension codes now use a restricted canonical alphabet (letters, digits, underscore and hyphen) because the internal cell key uses a pipe separator. This prevents ambiguous cell-key collisions. Added a regression test for delimiter injection.
- MCG v2 migration now performs a preflight before creating its event table: required legacy columns must exist, extensions.digest(bytea,text) must be available, and mcg_balances.user_id must have a valid single-column unique index/constraint for the balance upsert.
- Trade lookup casts the stored trade ID to text so UUID/text schema variants can be compared consistently; recipient eligibility still requires buyer or seller participation.
- Static production-safety assertions now check these preflight conditions.
- No migration was applied and no local test suite was executed. The migration remains blocked for production use until the read-only live schema audit confirms the assumptions and disposable-database tests validate SQL behavior.


## 2026-11-29 continuation — MFPI validator reachability correction

A source review found that the canonical dimension-code validator existed but the calculation entry points still called the broader generic string validator. Corrected both `weightedCellPriceKes` and `calculateMfpi` to enforce the canonical alphabet for commodity, grade and market codes. Added regression coverage for malformed trade codes in both public calculation entry points. Also made the final weighted-relative aggregate explicitly reject non-finite intermediate results.

This is a source-level correction only. The test cases are committed but have not been executed in this environment.


## Phase 17 — MFPI deterministic arithmetic hardening (2026-11-29)

- Updated `lib/mfpi.ts` to sort trade inputs by stable trade ID and basket cells by canonical cell key before aggregation. Equivalent input sets now produce a stable output ordering and deterministic accumulation order.
- Added compensated summation for quantity-weighted price numerators, total quantities and weighted basket relatives.
- Added explicit finite/positive validation for cell price relatives and headline aggregate quantity/trade-count totals. Overflow now returns `INVALID_INPUT` rather than a non-finite published result.
- Expanded `lib/mfpi.test.ts` with input-order invariance, cell-price overflow and cross-cell aggregate-overflow regressions.
- Updated the publication standard to describe these reproducibility controls and their limitations.
- Verification: source was re-fetched after writes and reviewed. The test suite, typecheck and local safety script have NOT been executed in this remote GitHub-only session. No MFPI data pipeline, database snapshot or public index publication was activated.

- Follow-up refinement: basket-weight validation now uses the same canonical cell ordering and compensated summation, so its tolerance check is not dependent on caller basket order.
- Extended `scripts/check-production-safety.mjs` to assert the deterministic MFPI path and the new regression tests are present. This is a static source assertion; it has not itself been executed here.


## Phase 18 — order payload and Go/C++ boundary hardening (2026-11-29)

- `lib/exchange/order-contract.ts`: accepts only plain JSON-like objects (ordinary or null prototype), requires every contract field to be an own property, and rejects unknown symbol-keyed properties. This prevents inherited values from satisfying required fields and prevents non-JSON object instances from crossing the public payload boundary.
- `lib/exchange/order-contract.test.ts`: added regressions for inherited/custom-prototype objects, class instances and symbol-keyed properties.
- `services/matcher-go/engine/engine.go`: validates positive matching timestamp, positive price/quantity/priority/expiry/version, canonical uppercase book codes, whitespace-only identity rejection, embedded NUL rejection and field/arena size limits before allocating C buffers or calling C++.
- `services/matcher-go/engine/engine_test.go`: added regression cases for invalid numeric fields, zero match time, malformed book codes and embedded NUL identities.
- `scripts/check-production-safety.mjs`: added static assertions requiring these TypeScript and Go boundary controls and their regression tests.
- Scope: this is input-boundary hardening only. It does not authenticate trader identity, allocate authoritative priority, persist orders, verify inventory/funds, or commit trades. Those remain database/service responsibilities.
- Verification: files were re-fetched and reviewed after commits. TypeScript tests, Go tests, cgo build, C++ build and the static safety script have NOT been executed in this remote GitHub-only session. No live database or payment integration was changed.


## Phase 19 — native matcher contract parity (2026-11-29)

- The C++ public matching function previously accepted arbitrary non-whitespace commodity, grade and market strings, while the Go/cgo boundary enforced uppercase ASCII codes limited to 32 bytes. Direct C++ callers could therefore bypass the canonical book-code contract.
- Native validation now requires commodity/grade/market codes to contain only uppercase ASCII letters, digits, underscore or hyphen, with a maximum of 32 bytes. Order and trader identities are non-empty, non-whitespace and limited to 128 bytes, matching the C ABI field bound.
- Added native regression cases for delimiter injection, lowercase codes and oversized direct-call identities.
- No matching priority, fill, expiry or self-trade behaviour was changed. The Go gateway still supplies match proposals only; no persistence or settlement was added.
- Verification: source files were fetched and reviewed before edits. CMake/CTest, Go tests, cgo build and static safety checks remain NOT RUN in this session.


## 2026-12-03 — infrastructure hardening branch

- Created `codex/exchange-infrastructure-hardening-2026-12-03` from
  `codex/production-hardening-2026-11-25`; protected `main` was not modified.
- Opened draft stacked PR #8 against the existing hardening branch.
- Fixed the anonymous market listing type mismatch by explicitly setting
  `seller_id: null` for anonymous listing results. The query remains against
  the existing `public.listings` table; it does not depend on the
  `public_listings` view because that view is part of a migration not yet
  applied to the connected production database.
- Fixed the QUBO simulated-annealing bit flip to preserve the `0 | 1` domain
  and added a regression assertion that every returned variable is binary.
- Standardized Node.js 24 in `package.json`, the lockfile, `.nvmrc`, Docker
  build/runtime images, GitHub Actions and both Vercel project settings.
- Enabled the existing Application CI verification workflow on pull requests
  to `main` and the prior hardening branch. GitHub created run #280, but its
  runner ID was 0 and no steps were assigned; the run failed before executing
  tests. Treat this as hosted-runner/allowance unavailable, not a code-test
  result.
- Both Vercel preview projects built the new branch successfully. Their logs
  show TypeScript completed, 13 static pages generated, and deployment
  completed. These previews are not production releases.
- A standalone TypeScript 5.8 compile and deterministic Node test harness for
  the QUBO implementation passed, including deterministic output, binary
  variable values, expected energy and invalid-iteration rejection.
- Full repository `npm test`, C++/CTest, Go tests, Docker build and the full
  local CI script remain NOT RUN in this session. The execution container has
  Node 22 rather than the newly required Node 24 and cannot reach GitHub/npm
  registries; the Vercel build independently verifies the Next.js production
  compilation and typecheck.
- No Supabase migration was applied, no production deployment was promoted,
  and no payment or settlement path was enabled.
- The connected production database migration history still requires
  reconciliation from `20261109072740` through the later repository
  migrations. Use the runbook at
  `docs/operations/production-hardening.md`; obtain explicit approval for
  the exact migration plan before any production apply.


## 2026-12-03 — read-only Supabase migration reconciliation

- Queried the connected PostgreSQL 17.6 catalog without modifying data or schema.
- Recorded migration history still ends at `20261109072740`, but
  `public.product_catalog` and `public.mcg_tokenomics` already exist. The
  tokenomics view already has `security_invoker=on`. Treat this as schema
  drift/manual DDL until each object is compared with its migration source;
  do not replay migrations solely because the history row is absent.
- Found a concrete blocker in `20261112000000_add_mushroom_product_catalog.sql`:
  the live product_catalog table has no `created_by` column, but the migration
  grants INSERT on that column and creates an owner policy using it. The
  `CREATE TABLE IF NOT EXISTS` statement will not add the missing column.
- Found a second blocker in `20261112001000_expand_product_catalog_categories.sql`:
  two live catalog rows use category `Potato`, while the proposed check
  constraint admits `Potatoes` but not `Potato`. Applying the constraint
  as written would fail unless the canonical category/data contract is
  reconciled first.
- Confirmed `public_listings`, the double-entry ledger tables, the new
  Exchange order-book tables and transactional outbox are absent; listing
  latitude/longitude columns are absent.
- Confirmed the existing privileged functions
  `compute_mfpi_daily`, `award_mcg` and `verify_trade_and_reward` have no
  pinned function search_path. The November 17 migration is intended to fix
  this and change staff authorization to trusted Auth app_metadata. The live
  `admins` table has RLS enabled but no policies; verify the staff identity
  transition before rollout.
- The November 29 MCG reward migration preflight's required relations/columns,
  digest function and unique balance index currently appear present. This is
  not permission to apply it and does not replace concurrency/logic tests.
- Added `supabase/audit_production_reconciliation.sql`, a SELECT-only audit
  script, and expanded the production-hardening runbook with these blockers.
- No production migration was applied. The exact migration sequence remains
  blocked on schema reconciliation, staging rehearsal, backup/restore
  verification, advisor review and explicit approval.


## 2026-12-03 — local CI runtime gate

- Updated `scripts/ci-local.sh` to fail fast unless Node.js major version is
  exactly 24, matching `.nvmrc`, `package.json`, Docker and Vercel.
- Previously the script printed the installed Node version but continued even
  when it was outside the supported runtime. This could produce misleading
  local verification under Node 22.
- This is a source change only. The shell script has not been executed in this
  remote session; GitHub Actions remains blocked before runner allocation.
