-- Run once in Supabase SQL Editor. Keeps existing Auth user IDs/passwords,
-- and creates a private username -> Auth email mapping for server-side login.

alter table public.profiles add column if not exists username text;
create unique index if not exists profiles_username_unique on public.profiles (lower(username)) where username is not null;

create schema if not exists private;
create table if not exists private.user_logins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  auth_email text not null unique
);
revoke all on schema private from public, anon, authenticated;
revoke all on table private.user_logins from public, anon, authenticated;
grant usage on schema private to service_role;
grant all on table private.user_logins to service_role;

-- Preserve current accounts: the username becomes the part before @ in the existing email.
with source as (
  select p.id,
         lower(regexp_replace(split_part(u.email, '@', 1), '[^a-zA-Z0-9_.-]', '', 'g')) as base_name,
         u.email
  from public.profiles p
  join auth.users u on u.id = p.id
), numbered as (
  select id, email,
         case when base_name is null or base_name = '' then 'member' else base_name end as base_name,
         row_number() over (partition by case when base_name is null or base_name = '' then 'member' else base_name end order by id) as rn
  from source
)
update public.profiles p
set username = case when n.rn = 1 then n.base_name else n.base_name || n.rn::text end
from numbered n
where p.id = n.id and (p.username is null or p.username = '');

insert into private.user_logins (user_id, username, auth_email)
select p.id, p.username, u.email
from public.profiles p
join auth.users u on u.id = p.id
where p.username is not null
on conflict (user_id) do update set username = excluded.username, auth_email = excluded.auth_email;

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  chosen_username text;
begin
  chosen_username := lower(coalesce(nullif(new.raw_user_meta_data->>'username', ''), split_part(new.email, '@', 1)));
  insert into public.profiles (id, display_name, username)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', chosen_username, 'کاربر'), chosen_username)
  on conflict (id) do update set username = coalesce(public.profiles.username, excluded.username);

  insert into private.user_logins (user_id, username, auth_email)
  values (new.id, chosen_username, new.email)
  on conflict (user_id) do update set username = excluded.username, auth_email = excluded.auth_email;
  return new;
end;
$$;


-- Only the server-side service-role key can call this lookup; never grant it to browser users.
create or replace function public.lookup_auth_email_for_username(p_username text)
returns text
language sql
stable
security definer
set search_path = private, public
as $$
  select auth_email from private.user_logins where username = lower(trim(p_username)) limit 1;
$$;
revoke all on function public.lookup_auth_email_for_username(text) from public, anon, authenticated;
grant execute on function public.lookup_auth_email_for_username(text) to service_role;
