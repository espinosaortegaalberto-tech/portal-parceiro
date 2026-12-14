-- ============================================================================
-- Migración 008: renombra "region" a "ciudad" y elimina "categoria" en partners.
-- Ejecutar manualmente en el SQL Editor de Supabase.
-- ============================================================================

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'partners' and column_name = 'region'
  ) then
    alter table public.partners rename column region to ciudad;
  end if;
end $$;

alter index if exists public.idx_partners_region rename to idx_partners_ciudad;

alter table public.partners drop column if exists categoria;
