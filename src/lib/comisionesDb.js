import { supabase } from './supabaseClient'
import { calcularComisionesPeriodo } from './calculoComisiones'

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
