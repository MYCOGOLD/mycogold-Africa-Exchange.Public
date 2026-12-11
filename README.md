# MycoGold Africa Exchange

MycoGold Africa Exchange is a single Next.js App Router application backed by Supabase and deployed on Vercel. The root-level GitHub Pages marketplace demo has been removed. There is no supported static marketplace or alternate order/payment surface.

## Stack

- Next.js App Router, React, TypeScript, Tailwind CSS
- Supabase Auth and PostgreSQL with Row Level Security (RLS)
- Vercel for production and preview deployments
- Safaricom Daraja configuration is reserved for a future, explicitly enabled payment integration

The production UI reads real marketplace listings from Supabase. It does not ship a local sample marketplace. Order requests currently record interest only; payment, M-PESA callbacks, escrow, and payouts remain disabled. Do not accept customer funds until the end-to-end payment and escrow gates below have passed.

## Requirements

- Node.js 24 LTS and npm
- Docker for local Supabase
- A Supabase project for hosted development, or the Supabase CLI for local development

## Run locally

```bash
npm ci
npx supabase start
cp .env.example .env.local
```

Copy the local Supabase URL, anon key, and service-role key printed by `npx supabase status` into `.env.local`. Apply migrations to the local database with:

```bash
npx supabase db reset
npm run dev
```

The application is available at `http://localhost:3000`. Never point local scripts at a production Supabase project. Review every migration against a disposable local or staging project before applying it elsewhere.

## Environment variables

Copy `.env.example` to `.env.local` for local work. Required and optional settings are documented in that file. Only `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `NEXT_PUBLIC_SITE_URL` may be exposed to the browser. The service-role/secret key, staff allowlist, and any Daraja credentials must remain server-only.

## Data and access control

- Public marketplace reads are limited by database policies to active, approved listings.
- Authenticated users can view their own profile and participant orders.
- Listing ownership and moderation are enforced in the database; staff-only service-role use is server-side.
- Ledger tables are not client-writable. Migrations should be applied and verified in a staging project before production.
- The database is the source of truth. Do not add production fallbacks to local arrays, static HTML, or demo fixtures.

## Tests and checks

```bash
npm run lint
npm run typecheck
npm test
npm run check:safety
npm run build
npm audit --audit-level=high
```

The CI workflow runs these checks and security scans on pull requests to `main`. GitHub Actions, CodeQL, Trivy, and Dependabot configuration is maintained in `.github/`.

## Deploy to Vercel

1. Connect the GitHub repository to Vercel as a Next.js project.
2. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `NEXT_PUBLIC_SITE_URL` for Preview and Production.
3. Add server-only Supabase keys only to the server environment that needs them.
4. Apply reviewed Supabase migrations to staging, verify RLS and backups, then promote with an approved change.
5. Confirm the Vercel build and `/api/health` and `/api/ready` checks before promoting a release.

Do not configure `next export`, the GitHub Pages build, or a static output directory. `vercel.json` uses the normal Next.js build output.

## M-PESA sandbox

Daraja credentials and environment names are documented in `.env.example`, but this repository does **not** currently have an enabled STK, callback, or escrow settlement path. The relevant API routes intentionally return `503`. A Daraja STK callback does not include a Safaricom HMAC signature; do not treat an unsigned callback as proof of payment. Before any sandbox or production collection is enabled, implement callback authenticity and transaction reconciliation according to the current Daraja contract, idempotent database settlement, append-only escrow accounting, and a separately verified payout flow. Test with Safaricom-issued sandbox credentials and a publicly reachable HTTPS callback URL in an isolated project.

## Production release gates

- Do not accept money while payment, escrow, or payout routes are disabled.
- Reconcile all Supabase migrations with the target project's schema before applying them.
- Verify RLS for every public table and test with anonymous, buyer, farmer, and staff accounts.
- Complete sandbox payment, callback replay, duplicate callback, dispute, refund, and payout tests before enabling customer funds.
- Require pull-request review and passing CI/security checks before merging to `main`.
