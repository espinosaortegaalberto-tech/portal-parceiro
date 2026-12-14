-- ============================================================================
-- Migración 010: CUI (código del punto de suministro de gas) en las ventas.
-- Ejecutar manualmente en el SQL Editor de Supabase.
--
-- El CPE de electricidad sigue en `id_contrato`. En una venta solo de gas,
-- `id_contrato` repite el CUI porque la columna es obligatoria.
-- ============================================================================

alter table public.ventas
  add column if not exists cui text;
