-- KOSHTARGAH database setup. Run the entire file in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'کاربر',
  avatar_url text,
  role text not null default 'member' check (role in ('admin','member')),
  can_upload boolean not null default false,
  subscription_plan text check (subscription_plan in ('weekly','monthly','yearly')),
  subscription_expires_at timestamptz,
  quota_bytes bigint not null default 5368709120 check (quota_bytes between 1073741824 and 536870912000),
  created_at timestamptz not null default now()
);

create table if not exists public.media (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  storage_path text not null unique,
  title text not null,
  media_type text not null check (media_type in ('image','video','audio')),
  mime_type text not null,
  size_bytes bigint not null default 0 check (size_bytes > 0),
  created_at timestamptz not null default now()
);

create or replace function public.has_active_subscription()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles p where p.id = auth.uid() and p.subscription_expires_at > now()) $$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin') $$;

create or replace function public.can_upload_media()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles p where p.id = auth.uid() and p.can_upload = true and p.subscription_expires_at > now()) $$;

create or replace function public.can_upload_file(p_size bigint)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.can_upload = true and p.subscription_expires_at > now()
      and p_size > 0 and p_size <= 524288000
      and coalesce((select sum(m.size_bytes) from public.media m where m.owner_id = p.id), 0) + p_size <= p.quota_bytes
  );
$$;

create or replace function public.update_my_profile(p_display_name text, p_avatar_url text default null)
returns void language plpgsql security definer set search_path = public
as $$
begin
  update public.profiles set
    display_name = left(coalesce(nullif(trim(p_display_name), ''), 'کاربر'), 60),
    avatar_url = p_avatar_url
  where id = auth.uid();
end;
$$;

create or replace function public.create_profile_for_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$ begin
  insert into public.profiles (id, display_name) values (new.id, coalesce(new.raw_user_meta_data->>'display_name', 'کاربر')) on conflict (id) do nothing;
  return new;
end; $$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile after insert on auth.users for each row execute procedure public.create_profile_for_new_user();

alter table public.profiles enable row level security;
alter table public.media enable row level security;

drop policy if exists "read own profile or admin" on public.profiles;
create policy "read own profile or admin" on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());
drop policy if exists "admin updates profiles" on public.profiles;
create policy "admin updates profiles" on public.profiles for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "members with subscription read shared media" on public.media;
create policy "members with subscription read shared media" on public.media for select to authenticated using (public.has_active_subscription());
drop policy if exists "authorized uploaders add media" on public.media;
create policy "authorized uploaders add media" on public.media for insert to authenticated with check (owner_id = auth.uid() and public.can_upload_file(size_bytes));
drop policy if exists "owners or admins delete media" on public.media;
create policy "owners or admins delete media" on public.media for delete to authenticated using ((owner_id = auth.uid() and public.can_upload_media()) or public.is_admin());

-- Create these buckets as PRIVATE/PUBLIC exactly as specified here.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('private-media', 'private-media', false, 524288000, array['image/jpeg','image/png','image/webp','image/gif','image/avif','video/mp4','video/quicktime','video/webm','audio/mpeg','audio/mp4','audio/wav','audio/ogg','audio/aac','audio/flac'])
on conflict (id) do update set public = false, file_size_limit = 524288000;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-avatars', 'profile-avatars', true, 4194304, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 4194304;

drop policy if exists "subscribers read private media" on storage.objects;
create policy "subscribers read private media" on storage.objects for select to authenticated using (bucket_id = 'private-media' and public.has_active_subscription());
drop policy if exists "authorized users upload own folder" on storage.objects;
create policy "authorized users upload own folder" on storage.objects for insert to authenticated with check (bucket_id = 'private-media' and (storage.foldername(name))[1] = auth.uid()::text and public.can_upload_file(coalesce((metadata->>'size')::bigint, 0)));
drop policy if exists "owners or admins remove media objects" on storage.objects;
create policy "owners or admins remove media objects" on storage.objects for delete to authenticated using (bucket_id = 'private-media' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

drop policy if exists "public can view profile avatars" on storage.objects;
create policy "public can view profile avatars" on storage.objects for select to public using (bucket_id = 'profile-avatars');
drop policy if exists "users upload own avatar" on storage.objects;
create policy "users upload own avatar" on storage.objects for insert to authenticated with check (bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "users update own avatar" on storage.objects;
create policy "users update own avatar" on storage.objects for update to authenticated using (bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = auth.uid()::text) with check (bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "users delete own avatar" on storage.objects;
create policy "users delete own avatar" on storage.objects for delete to authenticated using (bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = auth.uid()::text);

grant execute on function public.update_my_profile(text,text) to authenticated;
grant execute on function public.can_upload_file(bigint) to authenticated;

-- FIRST ADMIN: after registering your account, copy its UUID from Authentication > Users,
-- then run this once, replacing YOUR_AUTH_USER_UUID:
-- update public.profiles set role='admin', can_upload=true, subscription_plan='yearly', subscription_expires_at=now()+interval '365 days' where id='YOUR_AUTH_USER_UUID';
-- Admin grants subscriptions manually in the dashboard. No payment gateway is used.
