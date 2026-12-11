-- Phase 2: multiple compressed produce photos with owner-scoped metadata.
create table if not exists public.listing_media (
 id uuid primary key default gen_random_uuid(),
 listing_id uuid not null references public.listings(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 object_path text not null unique,
 media_type text not null default 'image' check(media_type='image'),
 content_type text not null check(content_type in ('image/jpeg','image/webp')),
 size_bytes integer not null check(size_bytes > 0 and size_bytes <= 409600),
 position smallint not null check(position between 0 and 5),
 created_at timestamptz not null default now(),
 unique(listing_id,position),
 constraint listing_media_owner_path check (split_part(object_path,'/',1)=owner_id::text)
);
create index if not exists listing_media_listing_position_idx on public.listing_media(listing_id,position);
create index if not exists listing_media_owner_created_idx on public.listing_media(owner_id,created_at desc);
alter table public.listing_media enable row level security;
revoke all on public.listing_media from public,anon,authenticated;
grant select,insert,delete on public.listing_media to authenticated;
drop policy if exists listing_media_select_visible on public.listing_media;
create policy listing_media_select_visible on public.listing_media for select to authenticated
using (
 owner_id=(select auth.uid())
 or exists(select 1 from public.listings l where l.id=listing_id and l.status='active')
);
drop policy if exists listing_media_insert_owner_pending on public.listing_media;
create policy listing_media_insert_owner_pending on public.listing_media for insert to authenticated
with check (
 owner_id=(select auth.uid())
 and exists(select 1 from public.listings l where l.id=listing_id and l.seller_id=(select auth.uid()) and l.status='pending')
 and split_part(object_path,'/',1)=(select auth.uid())::text
);
drop policy if exists listing_media_delete_owner_pending on public.listing_media;
create policy listing_media_delete_owner_pending on public.listing_media for delete to authenticated
using (
 owner_id=(select auth.uid())
 and exists(select 1 from public.listings l where l.id=listing_id and l.seller_id=(select auth.uid()) and l.status='pending')
);

-- All writes remain server-mediated; public bucket reads are already explicit.
drop policy if exists produce_listings_insert_own_folder on storage.objects;
drop policy if exists produce_listing_upload_own_folder on storage.objects;
drop policy if exists produce_listings_update_own_folder on storage.objects;
drop policy if exists produce_listing_delete_own_folder on storage.objects;
revoke insert,update,delete on storage.objects from public,anon,authenticated;
grant insert,select,update,delete on storage.objects to service_role;
update storage.buckets
set file_size_limit=409600,
    allowed_mime_types=array['image/jpeg','image/webp']
where id='produce-listings';