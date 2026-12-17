import { supabase } from './supabaseClient'
import {
  DIAS_MINIMOS_PAGO_DEFECTO,
  calcularContratos,
  proximaFechaPago,
  resumirPorPartner,
} from './liquidacion'

const TAMANO_PAGINA = 1000

function errorPagos(accion, error) {
  const falta =
    /pagos|pago_lineas/.test(error.message) && /does not exist|schema cache/.test(error.message)
  return new Error(
    falta
      ? 'Falta ejecutar en Supabase la migración 012_regularizaciones_y_pagos.sql.'
      : `${accion}: ${error.message}`
  )
}

async function leerTodo(tabla, columnas) {
  const filas = []
  for (let desde = 0; ; desde += TAMANO_PAGINA) {
    const { data, error } = await supabase
      .from(tabla)
      .select(columnas)
      .order('id')
      .range(desde, desde + TAMANO_PAGINA - 1)
    if (error) throw errorPagos(`Error al leer ${tabla}`, error)
    filas.push(...data)
    if (data.length < TAMANO_PAGINA) return filas
  }
}

// Estado de pagos de todos los partners a día de hoy.
export async function cargarLiquidacion() {
  const [ventas, comisiones, lineas, pagos, partners, config] = await Promise.all([
    leerTodo('ventas', '*'),
    leerTodo('comisiones', 'id_partner, periodo, config_snapshot'),
    leerTodo('pago_lineas', '*'),
    leerTodo('pagos', '*'),
    leerTodo('partners', 'id, nombre_empresa'),
    supabase.from('configuracion_comisiones').select('*').eq('vigente', true).maybeSingle(),
  ])
  if (config.error) throw new Error('Error al leer la configuración: ' + config.error.message)

  const fechaPago = proximaFechaPago()
  const diasMinimos = Number(config.data?.dias_minimos_pago ?? DIAS_MINIMOS_PAGO_DEFECTO)
  const nombres = new Map(partners.map((p) => [p.id, p.nombre_empresa]))
  const conNombre = (fila, idPartner) => ({ ...fila, nombre: nombres.get(idPartner) ?? idPartner })

  const resumen = resumirPorPartner(
    calcularContratos({ ventas, comisiones, lineas, fechaPago, diasMinimos })
  )
    .map((p) => conNombre(p, p.idPartner))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))

  return {
    fechaPago,
    diasMinimos,
    partners: resumen,
    pagos: pagos
      .map((p) => conNombre(p, p.id_partner))
      .sort((a, b) => b.created_at.localeCompare(a.created_at)),
  }
}

// Registra como pagado lo que un partner tiene en el próximo pago.
export async function registrarPago(partner) {
  const { data: pago, error } = await supabase
    .from('pagos')
    .insert({ id_partner: partner.idPartner, importe: partner.proximo })
    .select('id')
    .single()
  if (error) throw errorPagos('Error al registrar el pago', error)

  const { error: errLineas } = await supabase.from('pago_lineas').insert(
    partner.lineasProximo.map((c) => ({
      pago_id: pago.id,
      id_partner: c.idPartner,
      periodo: c.periodo,
      id_contrato: c.idContrato,
      importe: c.importeProximo,
    }))
  )
  if (errLineas) {
    // Sin desglose el pago no sirve: se deshace para no pagar dos veces.
    await supabase.from('pagos').delete().eq('id', pago.id)
    throw errorPagos('Error al registrar el pago', errLineas)
  }
}

// El desglose se borra en cascada y sus contratos vuelven a estar pendientes.
export async function anularPago(id) {
  const { error } = await supabase.from('pagos').delete().eq('id', id)
  if (error) throw errorPagos('Error al anular el pago', error)
}
