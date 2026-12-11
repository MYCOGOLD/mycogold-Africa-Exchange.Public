# Phase 1 — Authentication, profiles and admin governance

## Trust boundaries

- `profiles` contains user-editable presentation/contact data. The browser can insert a profile with `id`, `phone`, and `name`, and update only `phone` and `name`.
- Legacy `profiles.role` and `profiles.is_admin` columns remain for backwards-compatible reads, but browser roles have no INSERT or UPDATE privilege on them. They are not authorization sources.
- Self-selected account labels such as Farmer, Buyer, Seller, Trader, or Transporter are presentation/profile information. They do not grant staff access.
- `public.user_roles` is the server-controlled privileged-role registry. It is not readable or writable by browser roles. The initial admin assignment is bootstrapped from the existing server-managed `public.admins` email allowlist.
- Staff authorization is verified by the server after validating the Supabase access token with Auth, then querying active `user_roles` rows with a server-only credential. Never use `user_metadata` for authorization.

## Privileged roles

| Role | Capabilities |
|---|---|
| admin | All governance actions, staff role management |
| moderator | Listing moderation and seller verification |
| listing_reviewer | Approve/reject listings |
| seller_verifier | Verify/reject seller accounts |
| support | Read-only operations workspace and audit visibility |

Buyer, seller, trader, farmer and transporter are account types, not privileged staff roles.

## Admin workspace

- `/admin` verifies server-authorized staff access before rendering operations.
- `/api/admin/governance` provides no-store staff data and permission-scoped mutations.
- Seller verification is a separate account-level decision recorded in `seller_verifications`.
- A listing cannot be activated until its seller has a verified seller record and the reviewer confirms direct seller contact.
- Listing moderation, seller verification, and staff role changes append audit events to `admin_audit_logs`.
- Audit logs are append-only: UPDATE and DELETE are denied by grants and a database trigger.
- Role grants/revocations are available only to active admins. The final active admin cannot be revoked.

## Server/database enforcement

- RLS uses `public.has_staff_role(...)`, which checks the current Auth user against `user_roles`; it does not rely on potentially stale JWT role claims.
- Privileged RPCs are callable only by `service_role`, pin `search_path`, and independently validate the actor's role.
- Browser access to `user_roles`, `seller_verifications`, and `admin_audit_logs` is denied.
- Service-role credentials remain server-only and must never use a `NEXT_PUBLIC_` environment variable.

## Operational bootstrap

The production database contained one row in `public.admins`, matching one existing Auth account. The Phase 1 migration seeded that account as `admin` in `user_roles`. Confirm the account can access `/admin` after signing in. Grant further staff roles by exact Supabase Auth UUID from the Privileged role management panel.

## Remaining verification

A successful Vercel preview build validates compilation, not the complete governance flow. Before merging, verify:
1. Non-staff receives 403 from the governance API and cannot open admin data.
2. A normal user cannot alter `profiles.role` or `profiles.is_admin`.
3. Only an active admin can grant/revoke staff roles.
4. Seller verification is required before listing activation.
5. Each approval, rejection, verification and role change creates an immutable audit event.
6. GitHub Actions runs TypeScript, unit tests, and production build successfully.
