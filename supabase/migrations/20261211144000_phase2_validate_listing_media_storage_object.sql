create schema if not exists private;
revoke all on schema private from public,anon;
create or replace function private.validate_listing_media_object()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
 if not exists (
   select 1 from storage.objects so
   where so.bucket_id='produce-listings'
     and so.name=new.object_path
 ) then
   raise exception 'Produce media must reference an uploaded object in the seller storage folder.';
 end if;
 return new;
end;
$function$;
alter function private.validate_listing_media_object() set search_path = '';
revoke all on function private.validate_listing_media_object() from public,anon,authenticated,service_role;
drop trigger if exists listing_media_object_must_exist on public.listing_media;
create trigger listing_media_object_must_exist
before insert or update of object_path,owner_id,content_type,size_bytes
on public.listing_media
for each row execute function private.validate_listing_media_object();