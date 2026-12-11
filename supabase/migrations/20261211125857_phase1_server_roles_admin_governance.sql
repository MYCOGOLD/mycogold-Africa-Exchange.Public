-- Phase 1: server-controlled role assignments and admin governance.
create table if not exists public.user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('admin','moderator','listing_reviewer','seller_verifier','support')),
  granted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (user_id, role)
);
create index if not exists user_roles_active_user_idx on public.user_roles(user_id,role) where revoked_at is null;
alter table public.user_roles enable row level security;
revoke all on public.user_roles from public,anon,authenticated,service_role;

insert into public.user_roles(user_id,role)
select u.id,'admin' from auth.users u join public.admins a on lower(a.email)=lower(u.email)
on conflict(user_id,role) do update set revoked_at=null;

revoke insert,update on public.profiles from public,anon,authenticated;
grant insert(id,phone,name) on public.profiles to authenticated;
grant update(phone,name) on public.profiles to authenticated;

create table if not exists public.seller_verifications (
 seller_id uuid primary key references auth.users(id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','verified','rejected')),
 reviewed_by uuid references auth.users(id) on delete set null,
 reviewed_at timestamptz,
 notes text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint seller_verification_review_state check (
  (status='pending' and reviewed_by is null and reviewed_at is null)
  or (status in ('verified','rejected') and reviewed_by is not null and reviewed_at is not null)
 )
);
alter table public.seller_verifications enable row level security;
revoke all on public.seller_verifications from public,anon,authenticated,service_role;

create table if not exists public.admin_audit_logs (
 id uuid primary key default gen_random_uuid(),
 actor_id uuid not null references auth.users(id) on delete restrict,
 action text not null,
 target_type text not null,
 target_id text,
 metadata jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create index if not exists admin_audit_logs_created_idx on public.admin_audit_logs(created_at desc);
create index if not exists admin_audit_logs_actor_created_idx on public.admin_audit_logs(actor_id,created_at desc);
alter table public.admin_audit_logs enable row level security;
revoke all on public.admin_audit_logs from public,anon,authenticated,service_role;

create or replace function public.moderate_listing(p_listing_id uuid,p_status text,p_actor_id uuid,p_seller_contact_confirmed boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare listing_row record; seller_phone text; reviewed_at timestamptz := clock_timestamp();
begin
 if p_actor_id is null or not exists(select 1 from public.user_roles ur where ur.user_id=p_actor_id and ur.revoked_at is null and ur.role in ('admin','moderator','listing_reviewer')) then raise exception 'An authorized listing reviewer is required.'; end if;
 if p_status not in ('active','inactive') then raise exception 'Invalid moderation status.'; end if;
 select l.id,l.seller_id,l.status into listing_row from public.listings l where l.id=p_listing_id for update;
 if not found then raise exception 'Listing not found.'; end if;
 if p_status='active' then
  if p_seller_contact_confirmed is not true then raise exception 'Seller contact must be manually confirmed before approval.'; end if;
  select p.phone into seller_phone from public.profiles p where p.id=listing_row.seller_id;
  if seller_phone is null or length(trim(seller_phone))=0 then raise exception 'Seller has no contact phone on file.'; end if;
 end if;
 update public.listings set status=p_status,updated_at=reviewed_at,moderated_at=reviewed_at,seller_verified_at=case when p_status='active' then reviewed_at else null end where id=p_listing_id;
 insert into public.listing_moderation_events(listing_id,actor_id,previous_status,new_status,seller_contact_confirmed,created_at)
 values(p_listing_id,p_actor_id,listing_row.status,p_status,coalesce(p_seller_contact_confirmed,false),reviewed_at);
 insert into public.admin_audit_logs(actor_id,action,target_type,target_id,metadata,created_at)
 values(p_actor_id,'listing.'||p_status,'listing',p_listing_id::text,pg_catalog.jsonb_build_object('previous_status',listing_row.status,'new_status',p_status,'seller_contact_confirmed',coalesce(p_seller_contact_confirmed,false)),reviewed_at);
 return pg_catalog.jsonb_build_object('id',p_listing_id,'status',p_status,'moderated_at',reviewed_at,'seller_verified_at',case when p_status='active' then reviewed_at else null end);
end;$function$;
alter function public.moderate_listing(uuid,text,uuid,boolean) set search_path = '';
revoke all on function public.moderate_listing(uuid,text,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.moderate_listing(uuid,text,uuid,boolean) to service_role;

create or replace function public.review_seller_verification(p_seller_id uuid,p_status text,p_actor_id uuid,p_notes text default null)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare reviewed_at timestamptz:=clock_timestamp(); result_row public.seller_verifications%rowtype;
begin
 if p_actor_id is null or not exists(select 1 from public.user_roles ur where ur.user_id=p_actor_id and ur.revoked_at is null and ur.role in ('admin','moderator','seller_verifier')) then raise exception 'An authorized seller verifier is required.'; end if;
 if p_status not in ('verified','rejected') then raise exception 'Seller verification status must be verified or rejected.'; end if;
 if not exists(select 1 from auth.users u where u.id=p_seller_id) then raise exception 'Seller account not found.'; end if;
 insert into public.seller_verifications(seller_id,status,reviewed_by,reviewed_at,notes,created_at,updated_at)
 values(p_seller_id,p_status,p_actor_id,reviewed_at,nullif(pg_catalog.btrim(coalesce(p_notes,'')),''),reviewed_at,reviewed_at)
 on conflict(seller_id) do update set status=excluded.status,reviewed_by=excluded.reviewed_by,reviewed_at=excluded.reviewed_at,notes=excluded.notes,updated_at=excluded.updated_at
 returning * into result_row;
 insert into public.admin_audit_logs(actor_id,action,target_type,target_id,metadata,created_at)
 values(p_actor_id,'seller.'||p_status,'seller',p_seller_id::text,pg_catalog.jsonb_build_object('status',p_status,'notes_provided',result_row.notes is not null),reviewed_at);
 return pg_catalog.jsonb_build_object('seller_id',result_row.seller_id,'status',result_row.status,'reviewed_at',result_row.reviewed_at,'reviewed_by',result_row.reviewed_by);
end;$function$;
alter function public.review_seller_verification(uuid,text,uuid,text) set search_path = '';
revoke all on function public.review_seller_verification(uuid,text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.review_seller_verification(uuid,text,uuid,text) to service_role;
