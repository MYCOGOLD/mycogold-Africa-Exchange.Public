create or replace function public.moderate_listing(
 p_listing_id uuid,p_status text,p_actor_id uuid,p_seller_contact_confirmed boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $function$
declare listing_row record; seller_phone text; seller_status text; reviewed_at timestamptz:=clock_timestamp();
begin
 if p_actor_id is null or not exists(select 1 from public.user_roles ur where ur.user_id=p_actor_id and ur.revoked_at is null and ur.role in ('admin','moderator','listing_reviewer')) then raise exception 'An authorized listing reviewer is required.'; end if;
 if p_status not in ('active','inactive') then raise exception 'Invalid moderation status.'; end if;
 select l.id,l.seller_id,l.status into listing_row from public.listings l where l.id=p_listing_id for update;
 if not found then raise exception 'Listing not found.'; end if;
 if p_status='active' then
  if p_seller_contact_confirmed is not true then raise exception 'Seller contact must be manually confirmed before approval.'; end if;
  select p.phone into seller_phone from public.profiles p where p.id=listing_row.seller_id;
  if seller_phone is null or length(trim(seller_phone))=0 then raise exception 'Seller has no contact phone on file.'; end if;
  select sv.status into seller_status from public.seller_verifications sv where sv.seller_id=listing_row.seller_id;
  if seller_status is distinct from 'verified' then raise exception 'Seller must pass seller verification before listing activation.'; end if;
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