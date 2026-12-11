-- Defense in depth: no browser role may create, replace or delete produce objects.
revoke insert,update,delete on storage.objects from public,anon,authenticated;
drop policy if exists produce_listing_deny_client_insert on storage.objects;
create policy produce_listing_deny_client_insert on storage.objects as restrictive
for insert to anon,authenticated with check (false);
drop policy if exists produce_listing_deny_client_update on storage.objects;
create policy produce_listing_deny_client_update on storage.objects as restrictive
for update to anon,authenticated using (false) with check (false);
drop policy if exists produce_listing_deny_client_delete on storage.objects;
create policy produce_listing_deny_client_delete on storage.objects as restrictive
for delete to anon,authenticated using (false);
