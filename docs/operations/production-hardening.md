# MycoGold Africa Exchange — Production Hardening Runbook

Updated: 2026-12-03

## Safety boundaries

- `main` is the protected production baseline. All hardening work is isolated on
  `codex/exchange-infrastructure-hardening-2026-12-03`.
- Do not apply Supabase migrations to production from a developer shell or CI.
- Do not promote or deploy a production release as part of verification.
- Do not expose Supabase service-role keys, payment credentials, signing keys,
  or Vercel tokens to browser bundles, Git history, build logs, or artifacts.
- A matcher proposal is not an executed trade, payment, delivery, or settlement.
- The existing listing-based buyer-request workflow must remain distinct from
  the proposed limit-order book until a shared inventory reservation model and
  buyer-funds authority are approved and tested.

## Runtime baseline

Node.js 24 is the supported application runtime for Vercel, CI, and Docker.
Keep `.nvmrc`, `package.json` engines, `package-lock.json`, GitHub Actions,
and Docker base images aligned.

## Verification sequence

Run from a clean checkout with the supported toolchain:

1. `npm ci`
2. `npm run check:safety`
3. `npm run typecheck`
4. `npm test`
5. `npm run engine:test`
6. `npm run matcher:test`
7. `npm run build`
8. `npm run docker:build`

The repository's `npm run ci:local:offline` orchestrates the local suite
without the network-dependent dependency audit. Record any skipped command as
NOT RUN; source inspection is not evidence of a passing test.

## Supabase migration reconciliation — approval required

The connected production project was observed with migration history ending at
`20261109072740`. Repository migrations after that version are pending from
the perspective of that project, including the November 12, 13, 17, 18, and 29
migration series.

This is a reconciliation finding, not permission to apply those migrations.
Before any production migration:

1. Export and securely retain a current schema-only and data backup as
   appropriate; verify the restore procedure in a disposable project.
2. Compare the full repository migration list with
   `supabase_migrations.schema_migrations` from the intended project.
3. Inspect every pending migration in chronological order and verify its
   preconditions against the actual production schema.
4. Rehearse the complete sequence on a disposable Supabase project restored
   from a production-equivalent schema and representative anonymised data.
5. Run Supabase security and performance advisors after the rehearsal.
6. Produce a migration plan listing exact versions, expected DDL/data effects,
   lock/availability risks, rollback or forward-recovery strategy, and
   verification queries.
7. Obtain explicit approval for the exact production plan before applying it.

Never mark a migration as applied merely to make repository and database
history appear aligned. Never use `db push` as a substitute for understanding
the migration sequence.

## Security checks

- Keep RLS enabled on all tables in exposed schemas.
- Review each RLS policy for ownership and role checks; RLS enabled alone is
  not sufficient.
- Use trusted `app_metadata` for authorization, never user-editable metadata.
- Keep service-role access server-only.
- Pin privileged SQL function search paths and restrict EXECUTE grants.
- Enable leaked-password protection in Supabase Auth.
- Review public repository files with sensitive-sounding names and remove
  confidential content; filenames alone are not proof of a secret leak.
- Run secret scanning over current files and repository history before release.

## Scaling gates

Do not add Redis, extra worker fleets, or a dedicated matching cluster until
the workload requires them and the application has a tested integration.
First establish p50/p95/p99 latency, request rate, database saturation,
connection-pool wait time, queue lag, error rate, and realtime fan-out under
repeatable load tests.

Recommended staged load tests: 50, 100, 250, 500, then 1,000 concurrent
virtual users. These are test stages, not claims of current capacity.

## Post-quantum readiness

Use standardized, maintained implementations only. Treat hybrid ML-KEM TLS
support as a transport/provider capability to verify at each network hop.
Do not claim end-to-end post-quantum protection based solely on an edge TLS
setting. Keep application signing and key-management changes behind a separate
review and interoperability test plan.


## Live schema reconciliation findings — 2026-12-03

Read-only catalog queries were run against the connected Supabase project. No
schema or data was changed.

- PostgreSQL reports version 17.6 and the latest recorded migration remains
  `20261109072740`.
- The database already contains `public.product_catalog` and
  `public.mcg_tokenomics`, even though their repository migrations are not
  recorded as applied. The tokenomics view already has
  `security_invoker=on`. This proves migration-history/schema drift; the
  repository migration list must not be blindly replayed.
- The live `product_catalog` table has no `created_by` column and currently
  has only its primary-key and category/variety unique constraints. The
  November 12 initial migration uses `CREATE TABLE IF NOT EXISTS`, then
  grants INSERT on `created_by` and creates an ownership policy referencing
  `created_by`. Because the table already exists without that column, this
  migration is expected to fail at the grant/policy stage unless a reviewed
  reconciliation step first adds the missing column.
- The live catalog contains two rows with category `Potato`. The November 12
  category expansion constraint allows `Potatoes`, not `Potato`; applying
  that constraint as written would fail while those rows remain. Decide the
  canonical category and reconcile data/application contracts in staging
  before preparing a repair migration. Do not rewrite production catalog
  values automatically.
- `public.public_listings`, the new double-entry ledger tables, and the new
  Exchange execution/outbox tables are absent. The listing GPS columns are
  also absent.
- The three existing privileged functions
  `compute_mfpi_daily`, `award_mcg`, and `verify_trade_and_reward` have
  no pinned `search_path` configuration. The November 17 hardening migration
  sets an empty search path and tightens execution grants; rehearse it and
  verify application compatibility before applying.
- The `admins` table has RLS enabled but no policies. Existing staff listing
  policies reference this table, while the pending November 17 migration
  changes staff authorization to trusted Auth `app_metadata`. Existing staff
  identities/claims and the transition must be tested before rollout.
- All 25 public base tables observed had RLS enabled. This does not prove the
  policies are correct; the Supabase advisors still report policy/performance
  findings.
- The November 29 MCG reward migration's catalog preconditions currently
  appear satisfied: the required `verified_trades`, `mcg_ledger`, and
  `mcg_balances` columns exist, the `extensions.digest(bytea,text)`
  function exists, and `mcg_balances.user_id` has a valid single-column
  unique index. This is only a preflight observation, not authorization to
  apply or proof that the reward logic is safe under production concurrency.

A repeatable read-only query set is committed at
`supabase/audit_production_reconciliation.sql`. Run it against staging and
the intended production project before finalizing any migration sequence.


## Pending migration disposition

The following is a review queue, not an execution schedule. All entries remain
unapplied until the exact sequence is rehearsed and approved.

| Migration | Live observation | Required disposition |
|---|---|---|
| `20261112000000_add_mushroom_product_catalog.sql` | `product_catalog` already exists but lacks `created_by` | BLOCKED. Prepare a reconciliation migration that adds the required column and verifies ownership semantics before grants/policies. |
| `20261112001000_expand_product_catalog_categories.sql` | Two rows use `Potato`; proposed constraint only allows `Potatoes` | BLOCKED. Decide canonical category and reconcile application/data contracts in staging before adding the constraint. |
| `20261113000000_add_listing_gps_and_camera_storage.sql` | Listing coordinate columns are absent | Rehearse the additive column, coordinate constraint, storage policies and photo validation against staging. |
| `20261113130000_update_mcg_tokenomics_supply.sql` | Tokenomics view already exists with `security_invoker=on` | Compare live view definition and grants with the migration before recording or replaying anything. |
| `20261117063816_harden_public_access_and_function_search_paths.sql` | Public listings view absent; three definer functions have no pinned search path; staff policy uses `admins` | Rehearse column grants, view access, function ACLs and the migration from admins-table checks to trusted `app_metadata` roles. |
| `20261117070000_create_double_entry_ledger.sql` | Ledger tables absent | Rehearse from a clean staging schema; verify per-asset balancing, immutable rows, reversals, idempotency and service-role-only grants. |
| `20261118110548_restrict_client_storage_writes.sql` | Repeats storage-write revocation already present in the November 17 migration | Verify exact idempotency and upload route behavior after the earlier storage migration. |
| `20261129090000_create_exchange_execution_schema.sql` | Exchange tables and outbox absent | Keep books disabled. This migration does not implement submit/cancel/execute RPCs, shared inventory reservation or funded buyer orders. Do not enable trading. |
| `20261129120000_harden_mcg_reward_issuance.sql` | Declared schema/extension/unique-index preconditions appear present | Preflight is not a test. Rehearse concurrent retries, daily-cap serialization, hash-chain consistency, rollback and legacy ledger compatibility. |

The schema history should be reconciled with the actual object definitions,
not repaired by inserting rows into `supabase_migrations.schema_migrations`
without proof that each migration's complete effects are already present.
