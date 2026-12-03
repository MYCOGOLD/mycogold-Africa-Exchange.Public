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
