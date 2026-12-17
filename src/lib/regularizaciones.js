// Lógica pura (sin I/O) sobre duración y bajas de los contratos.
import { normalizarCodigo } from './ventasManuales'

export const DIAS_REGULARIZACION_DEFECTO = 90

// Fecha local en formato YYYY-MM-DD.
export function fechaISO(fecha = new Date()) {
  const mes = String(fecha.getMonth() + 1).padStart(2, '0')
  const dia = String(fecha.getDate()).padStart(2, '0')
  return `${fecha.getFullYear()}-${mes}-${dia}`
}

export function diasRegularizacion(config) {
  return Number(config?.dias_regularizacion ?? DIAS_REGULARIZACION_DEFECTO)
}

// Días desde el alta (fecha_cierre) hasta la baja o, si sigue activo, hasta `hoy`.
export function duracionContrato(venta, hoy = fechaISO()) {
  if (!venta.fecha_cierre) return null
  const fin = venta.fecha_baja ?? hoy
  return Math.round((Date.parse(fin) - Date.parse(venta.fecha_cierre)) / 86400000)
}

export function esRegularizacion(venta, config) {
  if (!venta.fecha_baja) return false
  const duracion = duracionContrato(venta)
  return duracion !== null && duracion >= 0 && duracion < diasRegularizacion(config)
}

// Asocia cada baja del Excel ({ cpe, cui, fecha_baja, fecha_alta }) con la venta
// guardada a la que se refiere: electricidad por CPE, gas por CUI.
export function emparejarBajas(bajas, ventas) {
  const emparejadas = new Map()

  for (const baja of bajas) {
    const cpe = normalizarCodigo(baja.cpe)
    const cui = normalizarCodigo(baja.cui)
    let candidatas = ventas.filter((v) => {
      const contrato = normalizarCodigo(v.id_contrato)
      const porLuz = v.electricidad && contrato === cpe
      const porGas = v.gas && ((cui && normalizarCodigo(v.cui) === cui) || contrato === cpe)
      // Una baja anterior al alta es de un contrato previo, no de esta venta.
      return (porLuz || porGas) && (!v.fecha_cierre || v.fecha_cierre <= baja.fecha_baja)
    })

    const mismaAlta = candidatas.filter((v) => v.fecha_cierre === baja.fecha_alta)
    if (mismaAlta.length > 0) candidatas = mismaAlta

    const venta = candidatas.sort((a, b) =>
      (b.fecha_cierre ?? '').localeCompare(a.fecha_cierre ?? '')
    )[0]
    if (venta && !emparejadas.has(venta.id)) emparejadas.set(venta.id, { venta, baja })
  }

  return [...emparejadas.values()]
}

// Al reemplazar el Excel de un mes no se pueden perder las ventas con baja: se
// traspasa la fecha a la fila nueva y, si el fichero nuevo ya no la trae, se
// conserva la venta anterior (la regularización es la que la descuenta).
export function conservarBajas(nuevas, anteriores, cargaId) {
  const resultado = nuevas.map((v) => ({ ...v }))

  for (const anterior of anteriores) {
    const igual = resultado.find(
      (v) =>
        normalizarCodigo(v.id_contrato) === normalizarCodigo(anterior.id_contrato) ||
        (anterior.cui && normalizarCodigo(v.cui) === normalizarCodigo(anterior.cui))
    )
    if (igual) {
      const fechaBaja = anterior.fecha_baja ?? igual.fecha_baja
      if (fechaBaja) igual.fecha_baja = fechaBaja
    } else {
      const { id: _id, created_at: _creada, ...datos } = anterior
      resultado.push({ ...datos, carga_id: cargaId })
    }
  }

  return resultado
}
