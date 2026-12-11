create schema if not exists private;
revoke all on schema private from public,anon;
grant usage on schema private to authenticated;

create or replace function private.has_staff_role(p_roles text[])
returns boolean language sql stable security definer set search_path = '' as $function$
 select exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.revoked_at is null and ur.role=any(p_roles));
$function$;
alter function private.has_staff_role(text[]) set search_path = '';
revoke all on function private.has_staff_role(text[]) from public,anon,authenticated;
grant execute on function private.has_staff_role(text[]) to authenticated;

drop policy if exists listings_select_staff on public.listings;
create policy listings_select_staff on public.listings for select to authenticated using(private.has_staff_role(array['admin','moderator','listing_reviewer']));
drop policy if exists listings_update_staff on public.listings;
create policy listings_update_staff on public.listings for update to authenticated using(private.has_staff_role(array['admin','moderator','listing_reviewer'])) with check(private.has_staff_role(array['admin','moderator','listing_reviewer']));
drop policy if exists trades_select_owner_or_staff on public.trades;
create policy trades_select_owner_or_staff on public.trades for select to authenticated using((select auth.uid())=user_id or private.has_staff_role(array['admin','moderator','support']));
drop function if exists public.has_staff_role(text[]);

drop policy if exists user_roles_deny_browser on public.user_roles;
create policy user_roles_deny_browser on public.user_roles for all to anon,authenticated using(false) with check(false);
drop policy if exists seller_verifications_deny_browser on public.seller_verifications;
create policy seller_verifications_deny_browser on public.seller_verifications for all to anon,authenticated using(false) with check(false);
drop policy if exists admin_audit_logs_deny_browser on public.admin_audit_logs;
create policy admin_audit_logs_deny_browser on public.admin_audit_logs for all to anon,authenticated using(false) with check(false);
drop policy if exists admins_deny_browser on public.admins;
create policy admins_deny_browser on public.admins for all to anon,authenticated using(false) with check(false);
revoke all on public.admins from public,anon,authenticated;