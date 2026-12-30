-- GoRide SG rebuild — SHOW JAYSON BEFORE RUNNING (SQL gate).
-- ride_orders already exists. Only creates 2 new tables, RLS on, no policies
-- (server uses SUPABASE_SECRET_KEY in Render env only).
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
alter table public.goride_passengers enable row level security;
alter table public.goride_drivers enable row level security;
alter table public.ride_orders enable row level security;
