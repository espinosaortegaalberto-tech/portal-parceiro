import { supabase } from './supabaseClient'
import { calcularComisionesPeriodo } from './calculoComisiones'
import { emparejarBajas } from './regularizaciones'
import { normalizarCodigo } from './ventasManuales'

// Las ventas dadas de alta a mano cuelgan de una "carga" propia por periodo,
// para que no se borren al reemplazar el Excel de ese mes.
export const CARGA_MANUAL = 'Ventas manuales'

// Máximo de filas que devuelve Supabase en una sola consulta.
const TAMANO_PAGINA = 1000

export async function obtenerVentasPeriodo(periodo, { idPartner } = {}) {
  const ventas = []
  for (let desde = 0; ; desde += TAMANO_PAGINA) {
    let query = supabase.from('ventas').select('*').eq('periodo', periodo)
    if (idPartner) query = query.eq('id_partner', idPartner)

    const { data, error } = await query.order('id').range(desde, desde + TAMANO_PAGINA - 1)
    if (error) throw new Error('Error al leer las ventas: ' + error.message)

    ventas.push(...data)
    if (data.length < TAMANO_PAGINA) return ventas
  }
}

// Recalcula con la configuración vigente, a partir de TODAS las ventas guardadas
// del periodo (Excel + manuales), las de un partner o las de todos.
export async function recalcularComisiones(periodo, { idPartner } = {}) {
  const { data: config, error: errConfig } = await supabase
    .from('configuracion_comisiones')
    .select('*')
    .eq('vigente', true)
    .maybeSingle()

  if (errConfig || !config) {
    throw new Error(
      'No se ha podido cargar la configuración de comisiones vigente: ' +
        (errConfig?.message ?? 'no encontrada')
    )
  }

  const ventas = await obtenerVentasPeriodo(periodo, { idPartner })
  const calculadas = calcularComisionesPeriodo(ventas, config)

  if (calculadas.length > 0) {
    const { error } = await supabase.from('comisiones').upsert(
      calculadas.map((c) => ({ ...c, periodo, config_snapshot: config })),
      { onConflict: 'id_partner,periodo' }
    )
    if (error) throw new Error('Error al guardar las comisiones calculadas: ' + error.message)
  }

  return calculadas
}

function errorBaja(accion, error) {
  const falta = /fecha_baja/.test(error.message) && /does not exist|schema cache/.test(error.message)
  return new Error(
    falta
      ? 'Falta ejecutar en Supabase la migración 012_regularizaciones_y_pagos.sql.'
      : `${accion}: ${error.message}`
  )
}

// Apunta (o borra) a mano la fecha de baja de una venta.
export async function guardarFechaBaja(venta, fechaBaja) {
  const { error } = await supabase
    .from('ventas')
    .update({ fecha_baja: fechaBaja || null })
    .eq('id', venta.id)
  if (error) throw errorBaja('Error al guardar la fecha de baja', error)
}

// Ventas guardadas (de cualquier periodo) a las que se refieren las bajas del Excel.
export async function buscarBajas(bajas) {
  const ventas = new Map()

  for (const [columna, campo] of [
    ['id_contrato', 'cpe'],
    ['cui', 'cui'],
  ]) {
    const codigos = [
      ...new Set(bajas.flatMap((b) => [b[campo], normalizarCodigo(b[campo])]).filter(Boolean)),
    ]
    for (let desde = 0; desde < codigos.length; desde += 100) {
      const { data, error } = await supabase
        .from('ventas')
        .select('*')
        .in(columna, codigos.slice(desde, desde + 100))
      if (error) throw new Error('Error al buscar los contratos dados de baja: ' + error.message)
      for (const venta of data) ventas.set(venta.id, venta)
    }
  }

  return emparejarBajas(bajas, [...ventas.values()])
}

// Guarda las fechas de baja que trae el Excel.
export async function aplicarBajas(bajas) {
  const emparejadas = await buscarBajas(bajas)
  let nRegistradas = 0

  for (const { venta, baja } of emparejadas) {
    // Una fecha ya apuntada no se pisa.
    if (venta.fecha_baja) continue
    const { error } = await supabase
      .from('ventas')
      .update({ fecha_baja: baja.fecha_baja })
      .eq('id', venta.id)
    if (error) throw errorBaja('Error al guardar las bajas', error)
    nRegistradas += 1
  }

  return { nRegistradas, nSinVenta: bajas.length - emparejadas.length }
}
