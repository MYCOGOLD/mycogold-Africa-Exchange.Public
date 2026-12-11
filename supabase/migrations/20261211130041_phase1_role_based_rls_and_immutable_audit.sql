create or replace function public.has_staff_role(p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1 from public.user_roles ur
    where ur.user_id = (select auth.uid())
      and ur.revoked_at is null
      and ur.role = any(p_roles)
  );
$function$;
alter function public.has_staff_role(text[]) set search_path = '';
revoke all on function public.has_staff_role(text[]) from public,anon;
grant execute on function public.has_staff_role(text[]) to authenticated;

drop policy if exists listings_select_staff on public.listings;
create policy listings_select_staff on public.listings for select to authenticated
using (public.has_staff_role(array['admin','moderator','listing_reviewer']));
drop policy if exists listings_update_staff on public.listings;
create policy listings_update_staff on public.listings for update to authenticated
using (public.has_staff_role(array['admin','moderator','listing_reviewer']))
with check (public.has_staff_role(array['admin','moderator','listing_reviewer']));

drop policy if exists trades_select_owner_or_staff on public.trades;
create policy trades_select_owner_or_staff on public.trades for select to authenticated
using ((select auth.uid()) = user_id or public.has_staff_role(array['admin','moderator','support']));

-- Audit events are append-only even for the server credential.
create or replace function public.prevent_admin_audit_mutation()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  raise exception 'Admin audit events are immutable.';
end;
$function$;
alter function public.prevent_admin_audit_mutation() set search_path = '';
revoke all on function public.prevent_admin_audit_mutation() from public,anon,authenticated,service_role;
drop trigger if exists admin_audit_logs_immutable on public.admin_audit_logs;
create trigger admin_audit_logs_immutable
before update or delete on public.admin_audit_logs
for each row execute function public.prevent_admin_audit_mutation();
revoke update,delete on public.admin_audit_logs from service_role;
grant select,insert on public.admin_audit_logs to service_role;