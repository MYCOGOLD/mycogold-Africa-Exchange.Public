# Security policy

## Reporting a vulnerability

Do not disclose vulnerabilities publicly. Contact the repository maintainers through GitHub's private vulnerability reporting feature. Include affected paths, impact, and safe reproduction details. Do not include production credentials or personal data.

## Security boundaries

- Never put service-role keys, Daraja credentials, or other privileged secrets in `NEXT_PUBLIC_` variables.
- Supabase RLS is the authorization boundary for client database access. Review new tables, grants, policies, and `SECURITY DEFINER` functions together.
- Payment and escrow routes must remain fail-closed until callback authenticity, idempotency, ledger transitions, dispute handling, reconciliation, and payout tests pass.
- Do not treat a Daraja STK callback as signed; reconcile it against the provider and the original server-created payment attempt.
- Do not deploy the removed root demo or enable synthetic market data as a product surface.

## Supported versions

Security updates are handled through Dependabot and reviewed CI checks. Report the package name, affected version, and lockfile advisory when reporting a dependency issue.
