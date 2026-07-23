-- Meal Plan — Supabase schema.
--
-- Run this ONCE in your project: Supabase dashboard → SQL Editor → New query →
-- paste all of it → Run. Safe to run again; it drops and recreates cleanly.
--
-- The model: one shared plan is a single JSONB document (the same shape the app
-- exports). Two people are members of it. The app never writes fields one at a
-- time — it merges the whole document, so the column is just `data jsonb`.

-- ---------------------------------------------------------------------------
-- tables
-- ---------------------------------------------------------------------------

create table if not exists public.plans (
  id         uuid primary key default gen_random_uuid(),
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.plan_members (
  plan_id    uuid references public.plans(id) on delete cascade,
  user_id    uuid references auth.users(id)  on delete cascade,
  created_at timestamptz not null default now(),
  primary key (plan_id, user_id)
);

alter table public.plans        enable row level security;
alter table public.plan_members enable row level security;

-- PostgREST checks table privileges as well as RLS, so grant them explicitly
-- rather than relying on dashboard toggles.
grant select, update on public.plans        to authenticated;
grant select         on public.plan_members to authenticated;

-- ---------------------------------------------------------------------------
-- row-level security
-- ---------------------------------------------------------------------------

-- You can read/write a plan only if you are a member of it.
drop policy if exists "members read plan"   on public.plans;
drop policy if exists "members write plan"  on public.plans;

create policy "members read plan" on public.plans
  for select using (
    id in (select plan_id from public.plan_members where user_id = auth.uid())
  );

create policy "members write plan" on public.plans
  for update using (
    id in (select plan_id from public.plan_members where user_id = auth.uid())
  ) with check (
    id in (select plan_id from public.plan_members where user_id = auth.uid())
  );

-- You can see your own memberships (needed so the app can look up your plan id).
drop policy if exists "see own memberships" on public.plan_members;

create policy "see own memberships" on public.plan_members
  for select using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- functions (run as owner, so they can create the first membership)
-- ---------------------------------------------------------------------------

-- Create a fresh plan and make the caller its first member. Returns the new
-- plan id, which is also the code the caller shares with their partner.
create or replace function public.create_plan()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id uuid;
begin
  if auth.uid() is null then
    raise exception 'must be signed in';
  end if;
  insert into public.plans default values returning id into new_id;
  insert into public.plan_members (plan_id, user_id) values (new_id, auth.uid());
  return new_id;
end;
$$;

-- Join an existing plan by its id. Knowing the id (an unguessable uuid) is the
-- gate — it is the invite code you hand to your partner.
create or replace function public.join_plan(target uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'must be signed in';
  end if;
  if not exists (select 1 from public.plans where id = target) then
    raise exception 'no plan with that code';
  end if;
  insert into public.plan_members (plan_id, user_id)
  values (target, auth.uid())
  on conflict do nothing;
  return target;
end;
$$;

grant execute on function public.create_plan()      to authenticated;
grant execute on function public.join_plan(uuid)    to authenticated;

-- ---------------------------------------------------------------------------
-- keep updated_at honest (so the app can tell whose row is newer)
-- ---------------------------------------------------------------------------

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists plans_touch on public.plans;
create trigger plans_touch before update on public.plans
  for each row execute function public.touch_updated_at();
