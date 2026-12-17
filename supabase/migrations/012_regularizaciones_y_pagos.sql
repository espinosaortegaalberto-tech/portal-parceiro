-- ============================================================================
-- Migración 012: bajas, regularizaciones y pagos por contrato.
-- Ejecutar manualmente en el SQL Editor de Supabase. Es idempotente.
-- ============================================================================

-- 1. Fecha de baja del contrato.
alter table public.ventas add column if not exists fecha_baja date;

-- 2. Plazos configurables.
alter table public.configuracion_comisiones
  add column if not exists dias_regularizacion integer not null default 90,
  add column if not exists dias_minimos_pago integer not null default 30;

drop function if exists public.versionar_configuracion_comisiones(
  numeric, numeric, numeric, integer, integer, numeric, numeric, numeric, numeric, numeric,
  numeric, numeric
);

create or replace function public.versionar_configuracion_comisiones(
  p_base_escalon_1 numeric,
  p_base_escalon_2 numeric,
  p_base_escalon_3 numeric,
  p_umbral_escalon_1 integer,
  p_umbral_escalon_2 integer,
  p_bonus_dd numeric,
  p_bonus_fe numeric,
  p_sva_tarifa_baja numeric,
  p_sva_tarifa_alta numeric,
  p_sva_umbral_pct numeric,
  p_potencia_umbral_kva numeric,
  p_base_alta_potencia numeric,
  p_dias_regularizacion integer default 90,
  p_dias_minimos_pago integer default 30
)
returns public.configuracion_comisiones
language plpgsql
security invoker
as $$
declare
  nueva public.configuracion_comisiones;
begin
  update public.configuracion_comisiones
  set vigente = false
  where vigente = true;

  insert into public.configuracion_comisiones (
    base_escalon_1, base_escalon_2, base_escalon_3,
    umbral_escalon_1, umbral_escalon_2,
    bonus_dd, bonus_fe,
    sva_tarifa_baja, sva_tarifa_alta, sva_umbral_pct,
    potencia_umbral_kva, base_alta_potencia,
    dias_regularizacion, dias_minimos_pago,
    vigente, vigente_desde
  ) values (
    p_base_escalon_1, p_base_escalon_2, p_base_escalon_3,
    p_umbral_escalon_1, p_umbral_escalon_2,
    p_bonus_dd, p_bonus_fe,
    p_sva_tarifa_baja, p_sva_tarifa_alta, p_sva_umbral_pct,
    p_potencia_umbral_kva, p_base_alta_potencia,
    p_dias_regularizacion, p_dias_minimos_pago,
    true, current_date
  )
  returning * into nueva;

  return nueva;
end;
$$;

grant execute on function public.versionar_configuracion_comisiones to authenticated;

-- 3. Pagos realizados y su desglose por contrato. Las líneas se identifican por
--    partner + periodo + contrato (no por el id de la venta) para que sigan
--    valiendo si se reemplaza el Excel de un mes.
create table if not exists public.pagos (
  id uuid primary key default gen_random_uuid(),
  id_partner text not null references public.partners (id),
  fecha_pago date not null default current_date,
  importe numeric(12, 2) not null,
  created_at timestamptz not null default now()
);

create table if not exists public.pago_lineas (
  id uuid primary key default gen_random_uuid(),
  pago_id uuid not null references public.pagos (id) on delete cascade,
  id_partner text not null references public.partners (id),
  periodo text not null,
  id_contrato text not null,
  importe numeric(12, 2) not null
);

create index if not exists idx_pagos_id_partner on public.pagos (id_partner);
create index if not exists idx_pago_lineas_pago on public.pago_lineas (pago_id);

alter table public.pagos enable row level security;
alter table public.pago_lineas enable row level security;
drop policy if exists "authenticated_all_pagos" on public.pagos;
create policy "authenticated_all_pagos" on public.pagos
  for all to authenticated using (true) with check (true);
drop policy if exists "authenticated_all_pago_lineas" on public.pago_lineas;
create policy "authenticated_all_pago_lineas" on public.pago_lineas
  for all to authenticated using (true) with check (true);

-- 4. Las comisiones que ya estaban marcadas como pagadas pasan al nuevo
--    registro, repartidas entre sus contratos, para no volver a pagarlas.
do $$
declare
  c record;
  nuevo uuid;
begin
  for c in
    select * from public.comisiones com
    where com.estado_pago = 'pagado'
      and not exists (
        select 1 from public.pago_lineas l
        where l.id_partner = com.id_partner and l.periodo = com.periodo
      )
      and exists (
        select 1 from public.ventas v
        where v.id_partner = com.id_partner and v.periodo = com.periodo
      )
  loop
    insert into public.pagos (id_partner, fecha_pago, importe)
    values (c.id_partner, coalesce(c.fecha_pago, current_date), c.total_comision)
    returning id into nuevo;

    insert into public.pago_lineas (pago_id, id_partner, periodo, id_contrato, importe)
    select
      nuevo, c.id_partner, c.periodo, v.id_contrato,
      round(c.total_comision / count(*) over (), 2)
        + case
            when row_number() over (order by v.id_contrato) = 1
            then c.total_comision - round(c.total_comision / count(*) over (), 2) * count(*) over ()
            else 0
          end
    from (
      select distinct id_contrato from public.ventas
      where id_partner = c.id_partner and periodo = c.periodo
    ) v;
  end loop;
end;
$$;
