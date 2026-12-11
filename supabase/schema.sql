-- Sari School Supplies - Supabase Schema & RLS Policies
-- Run this in your Supabase SQL Editor

-- 1. Products catalog
create table if not exists public.products (
  id text primary key,
  name text not null,
  category text not null,
  price integer not null check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  rating numeric(2,1) not null default 5.0,
  reviews integer not null default 0,
  image text not null,
  description text not null,
  details jsonb not null default '[]'::jsonb,
  badge text,
  featured boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.products enable row level security;

drop policy if exists "Products are publicly readable" on public.products;
create policy "Products are publicly readable"
  on public.products for select
  using (true);

-- 2. User profiles (linked to auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  first_name text not null default '',
  last_name text not null default '',
  phone text not null default '',
  default_address jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update
  using (auth.uid() = id);

-- 3. Cart items (per authenticated user)
create table if not exists public.cart_items (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id text not null references public.products(id) on delete cascade,
  quantity integer not null check (quantity > 0),
  updated_at timestamptz not null default now(),
  unique (user_id, product_id)
);

alter table public.cart_items enable row level security;

drop policy if exists "Users manage own cart items" on public.cart_items;
create policy "Users manage own cart items"
  on public.cart_items for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 4. Wishlist items (per authenticated user)
create table if not exists public.wishlist_items (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id text not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, product_id)
);

alter table public.wishlist_items enable row level security;

drop policy if exists "Users manage own wishlist items" on public.wishlist_items;
create policy "Users manage own wishlist items"
  on public.wishlist_items for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 5. Orders (supports both authenticated users and guest checkouts)
create table if not exists public.orders (
  id text primary key,
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  estimated_delivery text not null,
  status text not null default 'To Pay',
  payment_method text not null,
  shipping_method text not null,
  shipping_fee integer not null default 0,
  discount integer not null default 0,
  subtotal integer not null,
  total integer not null,
  address jsonb not null,
  payment_status text not null default 'Pending'
);

alter table public.orders enable row level security;

drop policy if exists "Users can view own orders" on public.orders;
create policy "Users can view own orders"
  on public.orders for select
  using (auth.uid() = user_id);

drop policy if exists "Anyone can create orders" on public.orders;
create policy "Anyone can create orders"
  on public.orders for insert
  with check (auth.uid() = user_id or user_id is null);

drop policy if exists "Users can update own orders" on public.orders;
create policy "Users can update own orders"
  on public.orders for update
  using (auth.uid() = user_id);

-- 6. Order items
create table if not exists public.order_items (
  id bigint generated always as identity primary key,
  order_id text not null references public.orders(id) on delete cascade,
  product_id text not null,
  name text not null,
  image text not null,
  unit_price integer not null,
  quantity integer not null check (quantity > 0)
);

alter table public.order_items enable row level security;

drop policy if exists "Users can view own order items" on public.order_items;
create policy "Users can view own order items"
  on public.order_items for select
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_id and o.user_id = auth.uid()
    )
  );

create or replace function public.can_insert_order_item(p_order_id text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.orders o
    where o.id = p_order_id
      and (o.user_id = auth.uid() or o.user_id is null)
  );
$$;

drop policy if exists "Anyone can insert order items for accessible orders" on public.order_items;
create policy "Anyone can insert order items for accessible orders"
  on public.order_items for insert
  with check (public.can_insert_order_item(order_id));

-- 7. Return / refund requests
create table if not exists public.return_requests (
  id text primary key,
  order_id text not null references public.orders(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  reason text not null,
  description text not null default '',
  status text not null default 'Requested',
  created_at timestamptz not null default now()
);

alter table public.return_requests enable row level security;

drop policy if exists "Users can view own return requests" on public.return_requests;
create policy "Users can view own return requests"
  on public.return_requests for select
  using (auth.uid() = user_id);

drop policy if exists "Anyone can create return requests" on public.return_requests;
create policy "Anyone can create return requests"
  on public.return_requests for insert
  with check (auth.uid() = user_id or user_id is null);

-- 8. Admin users & admin RLS policies
create table if not exists public.admin_users (
  email text primary key,
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;

drop policy if exists "Admins can check own admin status" on public.admin_users;
create policy "Admins can check own admin status"
  on public.admin_users for select
  using (lower(email) = lower(auth.jwt() ->> 'email'));

drop policy if exists "Admins can manage products" on public.products;
create policy "Admins can manage products"
  on public.products for all
  using (exists (select 1 from public.admin_users where lower(email) = lower(auth.jwt() ->> 'email')))
  with check (exists (select 1 from public.admin_users where lower(email) = lower(auth.jwt() ->> 'email')));

drop policy if exists "Admins can view all orders" on public.orders;
create policy "Admins can view all orders"
  on public.orders for select
  using (exists (select 1 from public.admin_users where lower(email) = lower(auth.jwt() ->> 'email')));

drop policy if exists "Admins can update all orders" on public.orders;
create policy "Admins can update all orders"
  on public.orders for update
  using (exists (select 1 from public.admin_users where lower(email) = lower(auth.jwt() ->> 'email')));

drop policy if exists "Admins can view all order items" on public.order_items;
create policy "Admins can view all order items"
  on public.order_items for select
  using (exists (select 1 from public.admin_users where lower(email) = lower(auth.jwt() ->> 'email')));

drop policy if exists "Admins can view all return requests" on public.return_requests;
create policy "Admins can view all return requests"
  on public.return_requests for select
  using (exists (select 1 from public.admin_users where lower(email) = lower(auth.jwt() ->> 'email')));

drop policy if exists "Admins can update all return requests" on public.return_requests;
create policy "Admins can update all return requests"
  on public.return_requests for update
  using (exists (select 1 from public.admin_users where lower(email) = lower(auth.jwt() ->> 'email')));

-- To grant admin access to an account, run:
-- insert into public.admin_users (email) values ('your-admin@example.com') on conflict do nothing;

-- 9. Automatic inventory sync on order placement & cancellation
create or replace function public.sync_stock_on_order_item()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.products
  set stock = greatest(0, stock - new.quantity)
  where id = new.product_id;
  return new;
end;
$$;

drop trigger if exists trg_sync_stock_on_order_item on public.order_items;
create trigger trg_sync_stock_on_order_item
  after insert on public.order_items
  for each row
  execute function public.sync_stock_on_order_item();

create or replace function public.restore_stock_on_order_cancel()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'Cancelled' and old.status <> 'Cancelled' then
    update public.products p
    set stock = p.stock + oi.quantity
    from public.order_items oi
    where oi.order_id = new.id
      and oi.product_id = p.id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_restore_stock_on_order_cancel on public.orders;
create trigger trg_restore_stock_on_order_cancel
  after update of status on public.orders
  for each row
  execute function public.restore_stock_on_order_cancel();

-- 10. Enable Supabase Realtime for live storefront & admin sync
do $$
begin
  alter publication supabase_realtime add table public.products;
exception when duplicate_object or undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.orders;
exception when duplicate_object or undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.return_requests;
exception when duplicate_object or undefined_object then null;
end $$;
