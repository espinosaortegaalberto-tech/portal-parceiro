-- ============================================================================
-- Migración 011: nuevo check de onboarding "Encuesta feedback".
-- Ejecutar manualmente en el SQL Editor de Supabase. Es idempotente.
-- ============================================================================

-- 1. Admitir el nuevo tipo de check.
alter table public.checks drop constraint if exists checks_tipo_check_check;
alter table public.checks add constraint checks_tipo_check_check check (
  tipo_check in (
    'formacion',
    'materiales_formacion',
    'credenciales_broker',
    'materiales_trade_marketing',
    'tarjeta_carburante',
    'encuesta_feedback'
  )
);

-- 2. Los partners nuevos se crean ya con este check en KO.
create or replace function public.crear_checks_iniciales()
returns trigger
language plpgsql
as $$
begin
  insert into public.checks (id_partner, tipo_check, estado)
  values
    (new.id, 'formacion', 'KO'),
    (new.id, 'materiales_formacion', 'KO'),
    (new.id, 'credenciales_broker', 'KO'),
    (new.id, 'materiales_trade_marketing', 'KO'),
    (new.id, 'tarjeta_carburante', 'KO'),
    (new.id, 'encuesta_feedback', 'KO')
  on conflict (id_partner, tipo_check) do nothing;
  return new;
end;
$$;

-- 3. Añadirlo en KO a los partners que ya existen.
insert into public.checks (id_partner, tipo_check, estado)
select id, 'encuesta_feedback', 'KO' from public.partners
on conflict (id_partner, tipo_check) do nothing;
