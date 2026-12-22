// Lógica pura (sin I/O) de qué hay que pagar a cada partner.
//
// El pago se sigue contrato a contrato. Para cada uno se compara lo que le
// corresponde hoy (la comisión de su mes sin los contratos regularizables) con
// lo que ya se le ha pagado:
//   - sin pagar, activo y con más de N días: entra en el próximo pago;
//   - ya pagado y ahora le corresponde otra cosa (baja antes de 90 días, o
//     cambio de escalón/SVA): la diferencia entra en el próximo pago.
import { calcularDetalleVentas } from './calculoComisiones'
import { duracionContrato, esRegularizacion, fechaISO } from './regularizaciones'

export const DIAS_MINIMOS_PAGO_DEFECTO = 30
export const DIA_PAGO = 20

// El día 20 del mes vigente; pasado ese día, el 20 del mes siguiente.
export function proximaFechaPago(hoy = fechaISO()) {
  const [anio, mes, dia] = hoy.split('-').map(Number)
  const fecha = new Date(anio, dia > DIA_PAGO ? mes : mes - 1, DIA_PAGO)
  return fechaISO(fecha)
}

const redondear = (importe) => Math.round(importe * 100) / 100
const clave = (idPartner, periodo, idContrato) => `${idPartner}|${periodo}|${idContrato}`

function agrupar(lista, obtenerClave) {
  const grupos = new Map()
  for (const elemento of lista) {
    const k = obtenerClave(elemento)
    const grupo = grupos.get(k) ?? []
    grupo.push(elemento)
    grupos.set(k, grupo)
  }
  return grupos
}

// Devuelve un elemento por contrato con su estado y lo que toca pagar.
export function calcularContratos({ ventas, comisiones, lineas, fechaPago, diasMinimos }) {
  const configPorMes = new Map(
    comisiones.map((c) => [`${c.id_partner}|${c.periodo}`, c.config_snapshot])
  )
  const derechos = new Map() // lo que corresponde hoy por cada contrato

  for (const [mes, ventasMes] of agrupar(ventas, (v) => `${v.id_partner}|${v.periodo}`)) {
    const config = configPorMes.get(mes)
    if (!config) continue
    const validas = ventasMes.filter((v) => !esRegularizacion(v, config))
    for (const { venta, total } of calcularDetalleVentas(validas, config)) {
      const k = clave(venta.id_partner, venta.periodo, venta.id_contrato)
      derechos.set(k, (derechos.get(k) ?? 0) + total)
    }
  }

  const ventasPorContrato = agrupar(ventas, (v) => clave(v.id_partner, v.periodo, v.id_contrato))
  const lineasPorContrato = agrupar(lineas, (l) => clave(l.id_partner, l.periodo, l.id_contrato))
  // Un contrato pagado puede no tener ya ventas (Excel reemplazado sin él).
  const claves = new Set([...ventasPorContrato.keys(), ...lineasPorContrato.keys()])

  const contratos = [...claves].map((k) => {
    const ventasContrato = ventasPorContrato.get(k) ?? []
    const pagos = lineasPorContrato.get(k) ?? []
    const referencia = ventasContrato[0] ?? pagos[0]
    const derecho = redondear(derechos.get(k) ?? 0)
    const pagado = redondear(pagos.reduce((acc, l) => acc + Number(l.importe), 0))
    const conBaja = ventasContrato.find((v) => v.fecha_baja)
    const dias = ventasContrato[0]
      ? duracionContrato(conBaja ?? ventasContrato[0], fechaPago)
      : null

    let estado
    let importeProximo = 0
    let importeEnEspera = 0
    let concepto = null

    if (pagos.length > 0) {
      estado = 'pagado'
      importeProximo = redondear(derecho - pagado)
      if (importeProximo !== 0) {
        concepto =
          derecho === 0 ? 'Regularización por baja' : 'Ajuste por cambio de escalón o SVA'
      }
    } else if (conBaja) {
      estado = 'baja'
    } else if (dias !== null && dias > diasMinimos) {
      estado = 'a_pagar'
      importeProximo = derecho
      concepto = 'Comisión'
    } else {
      estado = 'en_espera'
      importeEnEspera = derecho
    }

    return {
      idPartner: referencia.id_partner,
      periodo: referencia.periodo,
      idContrato: referencia.id_contrato,
      fechaAlta: ventasContrato[0]?.fecha_cierre ?? null,
      fechaBaja: conBaja?.fecha_baja ?? null,
      conVentas: ventasContrato.length > 0,
      dias,
      estado,
      concepto,
      pagado,
      importeProximo,
      importeEnEspera,
    }
  })

  // Si los ajustes de un mes se anulan entre sí no hay nada que mover (pasa con
  // los pagos antiguos, que se repartieron a partes iguales entre contratos).
  const ajustados = contratos.filter((c) => c.estado === 'pagado')
  for (const mes of agrupar(ajustados, (c) => `${c.idPartner}|${c.periodo}`).values()) {
    if (redondear(mes.reduce((acc, c) => acc + c.importeProximo, 0)) !== 0) continue
    for (const contrato of mes) {
      contrato.importeProximo = 0
      contrato.concepto = null
    }
  }

  return contratos
}

// Totales por partner. Siempre: acumulado = pagado + próximo pago + en espera.
export function resumirPorPartner(contratos) {
  return [...agrupar(contratos, (c) => c.idPartner)].map(([idPartner, suyos]) => {
    const sumar = (lista, campo) => redondear(lista.reduce((acc, c) => acc + c[campo], 0))
    const vigentes = suyos.filter((c) => c.conVentas)
    const enProximo = suyos.filter((c) => c.importeProximo !== 0)
    const pagado = sumar(suyos, 'pagado')
    const proximo = sumar(suyos, 'importeProximo')
    const enEspera = sumar(suyos, 'importeEnEspera')
    const contratosPorPeriodo = {}
    for (const { periodo } of vigentes) {
      contratosPorPeriodo[periodo] = (contratosPorPeriodo[periodo] ?? 0) + 1
    }

    return {
      idPartner,
      nContratos: vigentes.length,
      nBajas: vigentes.filter((c) => c.fechaBaja).length,
      nActivos: vigentes.filter((c) => !c.fechaBaja).length,
      contratosPorPeriodo,
      acumulado: redondear(pagado + proximo + enEspera),
      pagado,
      proximo,
      enEspera,
      lineasProximo: enProximo,
      comisionProximo: sumar(
        enProximo.filter((c) => c.estado === 'a_pagar'),
        'importeProximo'
      ),
      ajustesProximo: sumar(
        enProximo.filter((c) => c.estado === 'pagado'),
        'importeProximo'
      ),
    }
  })
}
