-- ============================================================================
-- StockPilot — Esquema Multi-Tenant para Supabase (PostgreSQL + RLS)
-- Ejecutar en Supabase SQL Editor. Idempotente donde es seguro y estricto en
-- aislamiento por comercio (business_id) y dueño (owner_user_id).
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Tabla: businesses (Comercios / Tenants)
-- ----------------------------------------------------------------------------
create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  rubro text,
  lead_time_days integer not null default 5
    check (lead_time_days >= 0 and lead_time_days <= 365),
  target_coverage_days integer not null default 15
    check (target_coverage_days >= 1 and target_coverage_days <= 365),
  dead_stock_days integer not null default 45
    check (dead_stock_days >= 1 and dead_stock_days <= 730),
  column_mapping jsonb,
  plan_status text not null default 'trial'
    check (plan_status in ('trial', 'active', 'paused')),
  active_until timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.businesses is
  'Comercios registrados en StockPilot (unidad de aislamiento multi-tenant).';
comment on column public.businesses.column_mapping is
  'Mapeo JSON guardado de columnas del Excel/CSV propio del comercio.';

-- ----------------------------------------------------------------------------
-- 2. Tabla: uploads (Cargas semanales de planillas)
-- ----------------------------------------------------------------------------
create table if not exists public.uploads (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  filename text not null check (char_length(trim(filename)) > 0),
  period_days integer not null check (period_days >= 1 and period_days <= 365),
  total_skus integer not null default 0 check (total_skus >= 0),
  critical_count integer not null default 0 check (critical_count >= 0),
  dead_stock_value numeric(14, 2) not null default 0 check (dead_stock_value >= 0),
  ai_executive_summary text,
  created_at timestamptz not null default now(),
  constraint uploads_id_business_unique unique (id, business_id)
);

comment on table public.uploads is
  'Historial de planillas procesadas por comercio con métricas agregadas.';

-- ----------------------------------------------------------------------------
-- 3. Tabla: product_snapshots (Foto determinística de cada SKU por carga)
-- ----------------------------------------------------------------------------
create table if not exists public.product_snapshots (
  id uuid primary key default gen_random_uuid(),
  upload_id uuid not null,
  business_id uuid not null references public.businesses (id) on delete cascade,
  sku text not null check (char_length(trim(sku)) > 0),
  name text not null check (char_length(trim(name)) > 0),
  supplier text,
  stock_qty numeric(12, 3) not null default 0 check (stock_qty >= 0),
  sold_qty numeric(12, 3) not null default 0 check (sold_qty >= 0),
  unit_cost numeric(14, 2) not null default 0 check (unit_cost >= 0),
  sale_price numeric(14, 2) not null default 0 check (sale_price >= 0),
  daily_velocity numeric(12, 4) not null default 0 check (daily_velocity >= 0),
  days_left numeric(12, 2) check (days_left is null or days_left >= 0),
  suggested_order_qty integer not null default 0 check (suggested_order_qty >= 0),
  dead_stock_value numeric(14, 2) not null default 0 check (dead_stock_value >= 0),
  status text not null
    check (status in ('critical', 'warning', 'dead_stock', 'healthy')),
  abc_class text not null
    check (abc_class in ('A', 'B', 'C')),
  constraint product_snapshots_upload_business_fk
    foreign key (upload_id, business_id)
    references public.uploads (id, business_id)
    on delete cascade
);

comment on table public.product_snapshots is
  'Métricas determinísticas por producto calculadas en cada carga semanal.';

-- ----------------------------------------------------------------------------
-- 4. Tabla: supplier_orders (Pedidos agrupados por proveedor para WhatsApp)
-- ----------------------------------------------------------------------------
create table if not exists public.supplier_orders (
  id uuid primary key default gen_random_uuid(),
  upload_id uuid not null,
  business_id uuid not null references public.businesses (id) on delete cascade,
  supplier_name text not null check (char_length(trim(supplier_name)) > 0),
  items_json jsonb not null default '[]'::jsonb
    check (jsonb_typeof(items_json) = 'array'),
  whatsapp_message text,
  status text not null default 'draft'
    check (status in ('draft', 'sent')),
  created_at timestamptz not null default now(),
  constraint supplier_orders_upload_business_fk
    foreign key (upload_id, business_id)
    references public.uploads (id, business_id)
    on delete cascade
);

comment on table public.supplier_orders is
  'Borradores y envíos de pedidos de reposición agrupados por proveedor.';

-- ----------------------------------------------------------------------------
-- 5. Índices de rendimiento y soporte a RLS multi-tenant
-- ----------------------------------------------------------------------------
create index if not exists idx_businesses_owner_user_id
  on public.businesses (owner_user_id);

-- Un comercio por usuario (simplifica el onboarding y el aislamiento del MVP).
create unique index if not exists uq_businesses_one_per_owner
  on public.businesses (owner_user_id);

create index if not exists idx_businesses_plan_status
  on public.businesses (plan_status);

create index if not exists idx_uploads_business_created_at
  on public.uploads (business_id, created_at desc);

create index if not exists idx_product_snapshots_business_upload
  on public.product_snapshots (business_id, upload_id);

create index if not exists idx_product_snapshots_upload_status
  on public.product_snapshots (upload_id, status);

create index if not exists idx_product_snapshots_upload_abc
  on public.product_snapshots (upload_id, abc_class);

create index if not exists idx_product_snapshots_upload_supplier
  on public.product_snapshots (upload_id, supplier);

create index if not exists idx_product_snapshots_business_sku
  on public.product_snapshots (business_id, sku);

create index if not exists idx_supplier_orders_business_upload
  on public.supplier_orders (business_id, upload_id);

create index if not exists idx_supplier_orders_business_status
  on public.supplier_orders (business_id, status, created_at desc);

-- ----------------------------------------------------------------------------
-- 6. Función auxiliar de verificación de propiedad del comercio
-- ----------------------------------------------------------------------------
create or replace function public.is_business_owner(target_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select exists (
    select 1
    from public.businesses b
    where b.id = target_business_id
      and b.owner_user_id = (select auth.uid())
  );
$fn$;

revoke all on function public.is_business_owner(uuid) from public;
grant execute on function public.is_business_owner(uuid) to authenticated;

-- Dueño del comercio Y plan no pausado: se usa en las políticas de INSERT para
-- que un plan paused no pueda crear nuevas cargas ni siquiera llamando a la
-- API de Supabase directamente (el historial sigue siendo consultable).
create or replace function public.is_business_active_owner(target_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select exists (
    select 1
    from public.businesses b
    where b.id = target_business_id
      and b.owner_user_id = (select auth.uid())
      and b.plan_status <> 'paused'
  );
$fn$;

revoke all on function public.is_business_active_owner(uuid) from public;
grant execute on function public.is_business_active_owner(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. Row Level Security (RLS) estricto en todas las tablas
-- ----------------------------------------------------------------------------
alter table public.businesses enable row level security;
alter table public.uploads enable row level security;
alter table public.product_snapshots enable row level security;
alter table public.supplier_orders enable row level security;

-- Revocar acceso anónimo explícitamente (defensa en profundidad)
revoke all on public.businesses from anon;
revoke all on public.uploads from anon;
revoke all on public.product_snapshots from anon;
revoke all on public.supplier_orders from anon;

-- Privilegios por columna en businesses: el dueño NO puede modificar
-- plan_status ni active_until (los gestiona el backend con service role o el
-- panel de administración). Sin esto, RLS por fila permitiría a un comercio
-- pausado ponerse "active" a sí mismo.
revoke insert, update on public.businesses from authenticated;
grant insert (
  owner_user_id, name, rubro, lead_time_days, target_coverage_days,
  dead_stock_days, column_mapping
) on public.businesses to authenticated;
grant update (
  name, rubro, lead_time_days, target_coverage_days,
  dead_stock_days, column_mapping
) on public.businesses to authenticated;

-- --- Políticas para public.businesses ---------------------------------------
drop policy if exists "businesses_select_own" on public.businesses;
create policy "businesses_select_own"
  on public.businesses
  for select
  to authenticated
  using (owner_user_id = (select auth.uid()));

drop policy if exists "businesses_insert_own" on public.businesses;
create policy "businesses_insert_own"
  on public.businesses
  for insert
  to authenticated
  with check (owner_user_id = (select auth.uid()));

drop policy if exists "businesses_update_own" on public.businesses;
create policy "businesses_update_own"
  on public.businesses
  for update
  to authenticated
  using (owner_user_id = (select auth.uid()))
  with check (owner_user_id = (select auth.uid()));

drop policy if exists "businesses_delete_own" on public.businesses;
create policy "businesses_delete_own"
  on public.businesses
  for delete
  to authenticated
  using (owner_user_id = (select auth.uid()));

-- --- Políticas para public.uploads ------------------------------------------
drop policy if exists "uploads_select_own_business" on public.uploads;
create policy "uploads_select_own_business"
  on public.uploads
  for select
  to authenticated
  using (public.is_business_owner(business_id));

drop policy if exists "uploads_insert_own_business" on public.uploads;
create policy "uploads_insert_own_business"
  on public.uploads
  for insert
  to authenticated
  with check (public.is_business_active_owner(business_id));

drop policy if exists "uploads_update_own_business" on public.uploads;
create policy "uploads_update_own_business"
  on public.uploads
  for update
  to authenticated
  using (public.is_business_owner(business_id))
  with check (public.is_business_owner(business_id));

drop policy if exists "uploads_delete_own_business" on public.uploads;
create policy "uploads_delete_own_business"
  on public.uploads
  for delete
  to authenticated
  using (public.is_business_owner(business_id));

-- --- Políticas para public.product_snapshots --------------------------------
drop policy if exists "product_snapshots_select_own_business" on public.product_snapshots;
create policy "product_snapshots_select_own_business"
  on public.product_snapshots
  for select
  to authenticated
  using (public.is_business_owner(business_id));

drop policy if exists "product_snapshots_insert_own_business" on public.product_snapshots;
create policy "product_snapshots_insert_own_business"
  on public.product_snapshots
  for insert
  to authenticated
  with check (public.is_business_active_owner(business_id));

drop policy if exists "product_snapshots_update_own_business" on public.product_snapshots;
create policy "product_snapshots_update_own_business"
  on public.product_snapshots
  for update
  to authenticated
  using (public.is_business_owner(business_id))
  with check (public.is_business_owner(business_id));

drop policy if exists "product_snapshots_delete_own_business" on public.product_snapshots;
create policy "product_snapshots_delete_own_business"
  on public.product_snapshots
  for delete
  to authenticated
  using (public.is_business_owner(business_id));

-- --- Políticas para public.supplier_orders ----------------------------------
drop policy if exists "supplier_orders_select_own_business" on public.supplier_orders;
create policy "supplier_orders_select_own_business"
  on public.supplier_orders
  for select
  to authenticated
  using (public.is_business_owner(business_id));

drop policy if exists "supplier_orders_insert_own_business" on public.supplier_orders;
create policy "supplier_orders_insert_own_business"
  on public.supplier_orders
  for insert
  to authenticated
  with check (public.is_business_active_owner(business_id));

drop policy if exists "supplier_orders_update_own_business" on public.supplier_orders;
create policy "supplier_orders_update_own_business"
  on public.supplier_orders
  for update
  to authenticated
  using (public.is_business_owner(business_id))
  with check (public.is_business_owner(business_id));

drop policy if exists "supplier_orders_delete_own_business" on public.supplier_orders;
create policy "supplier_orders_delete_own_business"
  on public.supplier_orders
  for delete
  to authenticated
  using (public.is_business_owner(business_id));

-- ----------------------------------------------------------------------------
-- 8. Guardado atómico de una carga completa (Fase 3)
-- ----------------------------------------------------------------------------
-- Inserta uploads + product_snapshots + supplier_orders y actualiza el mapeo de
-- columnas del comercio en UNA sola transacción. Es SECURITY INVOKER: corre con
-- los permisos del usuario autenticado, por lo que RLS sigue aplicando (un
-- comercio ajeno, o con plan paused, no puede insertar: error 42501).
create or replace function public.save_upload_results(
  p_business_id uuid,
  p_filename text,
  p_period_days integer,
  p_total_skus integer,
  p_critical_count integer,
  p_dead_stock_value numeric,
  p_ai_executive_summary text,
  p_snapshots jsonb,
  p_orders jsonb,
  p_column_mapping jsonb default null
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $fn$
declare
  v_upload_id uuid;
begin
  insert into public.uploads (
    business_id, filename, period_days, total_skus, critical_count,
    dead_stock_value, ai_executive_summary
  ) values (
    p_business_id, p_filename, p_period_days, p_total_skus, p_critical_count,
    p_dead_stock_value, p_ai_executive_summary
  )
  returning id into v_upload_id;

  insert into public.product_snapshots (
    upload_id, business_id, sku, name, supplier, stock_qty, sold_qty,
    unit_cost, sale_price, daily_velocity, days_left, suggested_order_qty,
    dead_stock_value, status, abc_class
  )
  select
    v_upload_id, p_business_id, s.sku, s.name, s.supplier, s.stock_qty,
    s.sold_qty, s.unit_cost, s.sale_price, s.daily_velocity, s.days_left,
    s.suggested_order_qty, s.dead_stock_value, s.status, s.abc_class
  from jsonb_to_recordset(coalesce(p_snapshots, '[]'::jsonb)) as s(
    sku text, name text, supplier text, stock_qty numeric, sold_qty numeric,
    unit_cost numeric, sale_price numeric, daily_velocity numeric,
    days_left numeric, suggested_order_qty integer, dead_stock_value numeric,
    status text, abc_class text
  );

  insert into public.supplier_orders (
    upload_id, business_id, supplier_name, items_json, whatsapp_message, status
  )
  select
    v_upload_id, p_business_id, o.supplier_name,
    coalesce(o.items_json, '[]'::jsonb), o.whatsapp_message, 'draft'
  from jsonb_to_recordset(coalesce(p_orders, '[]'::jsonb)) as o(
    supplier_name text, items_json jsonb, whatsapp_message text
  );

  if p_column_mapping is not null then
    update public.businesses
       set column_mapping = p_column_mapping
     where id = p_business_id;
  end if;

  return v_upload_id;
end;
$fn$;

revoke all on function public.save_upload_results(
  uuid, text, integer, integer, integer, numeric, text, jsonb, jsonb, jsonb
) from public, anon;
grant execute on function public.save_upload_results(
  uuid, text, integer, integer, integer, numeric, text, jsonb, jsonb, jsonb
) to authenticated;
