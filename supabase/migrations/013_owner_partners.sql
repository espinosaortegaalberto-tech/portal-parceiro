-- ============================================================================
-- Migración 013: añade el campo "owner" a los partners.
-- Los partners existentes quedan con el campo vacío (null).
-- Ejecutar manualmente en el SQL Editor de Supabase.
-- ============================================================================

alter table public.partners
  add column if not exists owner text;
