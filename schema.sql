-- GoRide SG rebuild — SHOW JAYSON BEFORE RUNNING (SQL gate).
-- ride_orders already exists. Only creates new goride_* tables, RLS on, no
-- policies, no anon grants (server uses SUPABASE_SECRET_KEY in Render env only).
-- Safe to re-run: create table if not exists throughout.
create table if not exists public.goride_passengers(
 id bigint generated always as identity primary key,
 name text, phone text unique not null, password_hash text not null,
 created_at timestamptz not null default now());
create table if not exists public.goride_drivers(
 id bigint generated always as identity primary key,
 name text, phone text unique not null, password_hash text not null,
 plate text, vehicle text, licence text,
 approved boolean not null default false, online boolean not null default false,
 created_at timestamptz not null default now());
-- Passenger <-> assigned driver chat (2026-12-31 server finish)
create table if not exists public.goride_messages(
 id bigint generated always as identity primary key,
 ride_id text not null, sender_role text not null check (sender_role in ('passenger','driver')),
 sender_phone text not null, body text not null,
 created_at timestamptz not null default now());
-- Latest driver GPS point (one row per driver)
create table if not exists public.goride_locations(
 phone text primary key, lat double precision not null, lng double precision not null,
 updated_at timestamptz not null default now());
-- HitPay Card/PayNow attempts. Only reference + status stored, never card data.
create table if not exists public.goride_payments(
 id bigint generated always as identity primary key,
 ride_id text not null, reference text unique not null, hitpay_id text,
 method text not null, amount_cents integer not null,
 status text not null default 'pending', paid_at timestamptz,
 created_at timestamptz not null default now());
-- Automatic ERP charges, one per gantry per ride
create table if not exists public.goride_erp_charges(
 id bigint generated always as identity primary key,
 ride_id text not null, gantry_id text not null, gantry_name text, rate_group text,
 crossed_at timestamptz, amount_cents integer not null, source text not null default 'auto',
 created_at timestamptz not null default now(),
 unique (ride_id, gantry_id));
-- PDVL/TDVL check (2026-12-31): type + expiry + admin check status only.
-- No NRIC, date of birth or licence photo columns — driver self-checks
-- OneMotoring; admin records the result here. Safe to re-run.
alter table public.goride_drivers add column if not exists licence_type text check (licence_type in ('PDVL','TDVL'));
alter table public.goride_drivers add column if not exists licence_expiry date;
alter table public.goride_drivers add column if not exists licence_status text not null default 'pending' check (licence_status in ('pending','active','rejected'));
alter table public.goride_drivers add column if not exists licence_checked_at timestamptz;
alter table public.goride_drivers add column if not exists licence_reject_reason text;
alter table public.goride_passengers enable row level security;
alter table public.goride_drivers enable row level security;
alter table public.goride_messages enable row level security;
alter table public.goride_locations enable row level security;
alter table public.goride_payments enable row level security;
alter table public.goride_erp_charges enable row level security;
alter table public.ride_orders enable row level security;
