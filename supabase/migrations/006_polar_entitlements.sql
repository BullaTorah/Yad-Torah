-- Polar lifetime / patron entitlements (additive).
-- Does not delete or reset existing user rows.
-- Apply only when explicitly requested.

alter table profiles
  add column if not exists access_tier text not null default 'free';

alter table profiles
  add column if not exists is_patron boolean not null default false;

alter table profiles
  add column if not exists polar_customer_id text;

alter table profiles
  add column if not exists entitled_at timestamptz;

alter table profiles
  drop constraint if exists profiles_access_tier_check;

alter table profiles
  add constraint profiles_access_tier_check
  check (access_tier in ('free', 'lifetime'));

comment on column profiles.access_tier is
  'free or lifetime. Written only by service role after Polar payment.';

comment on column profiles.is_patron is
  'True after a Patron purchase. Never cleared by a later Lifetime purchase.';

create table if not exists polar_orders (
  id uuid primary key default gen_random_uuid(),
  polar_order_id text not null unique,
  user_id uuid references profiles(id) on delete set null,
  email text,
  product text not null,
  status text not null default 'pending',
  payload jsonb,
  created_at timestamptz not null default now(),
  applied_at timestamptz
);

create index if not exists polar_orders_email_idx
  on polar_orders (lower(email));

create index if not exists polar_orders_user_idx
  on polar_orders (user_id);

create table if not exists sponsor_credits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  remaining integer not null default 1,
  created_at timestamptz not null default now()
);

create index if not exists sponsor_credits_user_idx
  on sponsor_credits (user_id);

alter table polar_orders enable row level security;
alter table sponsor_credits enable row level security;

drop policy if exists "Users read own sponsor credits" on sponsor_credits;
create policy "Users read own sponsor credits"
  on sponsor_credits for select
  using (auth.uid() = user_id);

-- Authenticated users may read profiles (including entitlement columns)
-- but may only update display/streak fields.
revoke update on profiles from authenticated;
grant select on profiles to authenticated;
grant update (display_name, reading_streak, reading_streak_on) on profiles to authenticated;

grant select on sponsor_credits to authenticated;

create or replace function public.user_id_for_confirmed_email(p_email text)
returns uuid
language sql
security definer
set search_path = public
as $$
  select id
  from auth.users
  where lower(email) = lower(trim(p_email))
    and email_confirmed_at is not null
  limit 1;
$$;

revoke all on function public.user_id_for_confirmed_email(text) from public;
grant execute on function public.user_id_for_confirmed_email(text) to service_role;
