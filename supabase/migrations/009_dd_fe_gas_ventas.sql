-- ============================================================================
-- Migración 009: débito directo y factura electrónica propios del gas.
-- Ejecutar manualmente en el SQL Editor de Supabase.
--
-- Las columnas admiten NULL a propósito: NULL significa "el gas tiene el mismo
-- valor que la electricidad" (es el caso de las ventas cargadas desde Excel,
-- que solo traen un valor por contrato).
-- ============================================================================

alter table public.ventas
  add column if not exists debito_directo_gas boolean,
  add column if not exists factura_electronica_gas boolean;
