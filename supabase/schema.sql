-- Marsool database for Supabase.
-- Run this once in the Supabase dashboard: SQL Editor > New query > paste > Run.
--
-- The app keeps the document model it had inside Claude: every record is a
-- JSON document addressed by (collection, id), e.g. ('orders', 'abc123').
-- Collections: users, restaurants, orders, settings, driverLocations, places.
-- Accounts use Supabase Auth: phone number 0612345678 signs in as
-- 0612345678@marsool.app with a password (no SMS, no email is sent).

create table if not exists public.docs (
  collection text not null,
  id         text not null,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (collection, id)
);
create index if not exists docs_collection_idx on public.docs (collection);
alter table public.docs replica identity full;

-- Live updates (onSnapshot in the app).
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; end $$;

-- Who is calling: phone from the auth email, role from their users document.
create or replace function public.my_phone() returns text
language sql stable as $$
  select nullif(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1), '')
$$;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select data ->> 'role' from public.docs
  where collection = 'users' and id = public.my_phone()
$$;

-- Shallow merge used by doc.update(); returns false when the doc is missing.
create or replace function public.doc_merge(c text, i text, patch jsonb) returns boolean
language plpgsql as $$
begin
  update public.docs set data = data || patch, updated_at = now()
  where collection = c and id = i;
  return found;
end $$;

-- Sign-up helpers, callable before an account exists.
create or replace function public.owner_exists() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.docs where collection = 'users' and data ->> 'role' = 'owner')
$$;

create or replace function public.check_driver_code(p_code text) returns boolean
language sql stable security definer set search_path = public as $$
  select upper(coalesce(p_code, '')) = upper(coalesce(
    (select data ->> 'code' from public.docs where collection = 'settings' and id = 'driverCode'),
    'MRS-2026'))
$$;

-- Creates the caller's users document after Supabase sign-up.
-- Drivers need the current driver code; only the first owner may register.
create or replace function public.register_profile(p_name text, p_role text, p_code text default null) returns void
language plpgsql security definer set search_path = public as $$
declare ph text := public.my_phone();
begin
  if ph is null then raise exception 'not signed in'; end if;
  if exists (select 1 from public.docs where collection = 'users' and id = ph) then
    raise exception 'profile exists';
  end if;
  if p_role = 'driver' then
    if not public.check_driver_code(p_code) then raise exception 'bad driver code'; end if;
  elsif p_role = 'owner' then
    if public.owner_exists() then raise exception 'owner exists'; end if;
    insert into public.docs (collection, id, data)
    values ('settings', 'driverCode', jsonb_build_object('code', 'MRS-' || upper(substr(md5(random()::text), 1, 4))))
    on conflict (collection, id) do nothing;
  elsif p_role <> 'customer' then
    raise exception 'bad role';
  end if;
  perform set_config('marsool.trusted', '1', true);
  insert into public.docs (collection, id, data) values ('users', ph, jsonb_build_object(
    'name', p_name, 'phone', ph, 'role', p_role,
    'createdAt', (extract(epoch from now()) * 1000)::bigint));
end $$;

-- Nobody but the owner may create a users document directly or change a role.
create or replace function public.guard_users() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.collection = 'users'
     and (tg_op = 'INSERT' or (old.data ->> 'role') is distinct from (new.data ->> 'role'))
     and coalesce(current_setting('marsool.trusted', true), '') <> '1'
     and public.my_role() is distinct from 'owner' then
    raise exception 'not allowed to set role';
  end if;
  return new;
end $$;
drop trigger if exists guard_users on public.docs;
create trigger guard_users before insert or update on public.docs
  for each row execute function public.guard_users();

-- Row level security.
alter table public.docs enable row level security;

drop policy if exists docs_read on public.docs;
create policy docs_read on public.docs for select to authenticated using (
  not (collection = 'settings' and id = 'driverCode') or public.my_role() = 'owner'
);

drop policy if exists docs_insert on public.docs;
create policy docs_insert on public.docs for insert to authenticated with check (
  (collection = 'orders' and data ->> 'customerPhone' = public.my_phone())
  or (collection = 'orders' and public.my_role() = 'owner')
  or (collection = 'driverLocations' and id = public.my_phone())
  or (collection in ('restaurants', 'places', 'settings', 'users') and public.my_role() = 'owner')
);

-- Orders, restaurants (ratings) and users (ratings, shifts) are updated by
-- several roles in the current app; tighten these with RPCs later.
drop policy if exists docs_update on public.docs;
create policy docs_update on public.docs for update to authenticated using (
  collection in ('orders', 'users', 'restaurants')
  or (collection = 'driverLocations' and id = public.my_phone())
  or public.my_role() = 'owner'
) with check (true);

drop policy if exists docs_delete on public.docs;
create policy docs_delete on public.docs for delete to authenticated using (
  public.my_role() = 'owner'
  or (collection = 'driverLocations' and id = public.my_phone())
);

grant execute on function public.owner_exists() to anon, authenticated;
grant execute on function public.check_driver_code(text) to anon, authenticated;
grant execute on function public.register_profile(text, text, text) to authenticated;
grant execute on function public.doc_merge(text, text, jsonb) to authenticated;
