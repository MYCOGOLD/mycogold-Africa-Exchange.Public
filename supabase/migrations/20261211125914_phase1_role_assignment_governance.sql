-- Phase 1 follow-up: audited role assignment lifecycle.
create or replace function public.grant_user_role(
  p_target_user_id uuid,
  p_role text,
  p_actor_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  event_time timestamptz := clock_timestamp();
begin
  if not exists (
    select 1 from public.user_roles ur
    where ur.user_id = p_actor_id and ur.role = 'admin' and ur.revoked_at is null
  ) then
    raise exception 'Only an active admin can grant staff roles.';
  end if;
  if p_role not in ('admin','moderator','listing_reviewer','seller_verifier','support') then
    raise exception 'Unsupported privileged role.';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_target_user_id) then
    raise exception 'Target account not found.';
  end if;
  insert into public.user_roles(user_id,role,granted_by,created_at,revoked_at)
  values(p_target_user_id,p_role,p_actor_id,event_time,null)
  on conflict(user_id,role) do update set granted_by=excluded.granted_by,created_at=excluded.created_at,revoked_at=null;
  insert into public.admin_audit_logs(actor_id,action,target_type,target_id,metadata,created_at)
  values(p_actor_id,'role.granted','user_role',p_target_user_id::text,
    pg_catalog.jsonb_build_object('role',p_role),event_time);
  return pg_catalog.jsonb_build_object('user_id',p_target_user_id,'role',p_role,'granted_at',event_time);
end;
$function$;
alter function public.grant_user_role(uuid,text,uuid) set search_path = '';
revoke all on function public.grant_user_role(uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.grant_user_role(uuid,text,uuid) to service_role;

create or replace function public.revoke_user_role(
  p_target_user_id uuid,
  p_role text,
  p_actor_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  event_time timestamptz := clock_timestamp();
  active_admins integer;
begin
  if not exists (
    select 1 from public.user_roles ur
    where ur.user_id = p_actor_id and ur.role = 'admin' and ur.revoked_at is null
  ) then
    raise exception 'Only an active admin can revoke staff roles.';
  end if;
  if p_role not in ('admin','moderator','listing_reviewer','seller_verifier','support') then
    raise exception 'Unsupported privileged role.';
  end if;
  if p_role = 'admin' then
    select count(*) into active_admins from public.user_roles
    where role = 'admin' and revoked_at is null;
    if exists(select 1 from public.user_roles where user_id=p_target_user_id and role='admin' and revoked_at is null)
       and active_admins <= 1 then
      raise exception 'The final active admin cannot be revoked.';
    end if;
  end if;
  update public.user_roles set revoked_at=event_time
  where user_id=p_target_user_id and role=p_role and revoked_at is null;
  if not found then raise exception 'Active role assignment not found.'; end if;
  insert into public.admin_audit_logs(actor_id,action,target_type,target_id,metadata,created_at)
  values(p_actor_id,'role.revoked','user_role',p_target_user_id::text,
    pg_catalog.jsonb_build_object('role',p_role),event_time);
  return pg_catalog.jsonb_build_object('user_id',p_target_user_id,'role',p_role,'revoked_at',event_time);
end;
$function$;
alter function public.revoke_user_role(uuid,text,uuid) set search_path = '';
revoke all on function public.revoke_user_role(uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.revoke_user_role(uuid,text,uuid) to service_role;
