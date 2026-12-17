import { describe, expect, it } from 'vitest'
import {
  conservarBajas,
  duracionContrato,
  emparejarBajas,
  esRegularizacion,
} from './regularizaciones'

const venta = (extra = {}) => ({
  electricidad: true,
  gas: false,
  fecha_cierre: '2026-10-01',
  fecha_baja: null,
  ...extra,
})

describe('bajas de contratos', () => {
  it('sin baja, la duración llega hasta hoy', () => {
    expect(duracionContrato(venta(), '2026-10-31')).toBe(30)
    expect(duracionContrato(venta({ fecha_baja: '2026-10-11' }), '2026-12-31')).toBe(10)
    expect(duracionContrato(venta({ fecha_cierre: null }), '2026-10-31')).toBeNull()
  })

  it('solo regulariza bajas antes de 90 días desde el alta', () => {
    expect(esRegularizacion(venta({ fecha_baja: '2026-12-29' }), {})).toBe(true)
    expect(esRegularizacion(venta({ fecha_baja: '2026-12-30' }), {})).toBe(false)
    expect(esRegularizacion(venta(), {})).toBe(false)
    expect(esRegularizacion(venta({ fecha_baja: '2026-10-20' }), { dias_regularizacion: 15 })).toBe(
      false
    )
  })

  it('asocia la baja del Excel al contrato dado de alta antes de ella', () => {
    const ventas = [
      venta({ id: 'a', id_contrato: 'CPE1', fecha_cierre: '2026-05-01' }),
      venta({ id: 'b', id_contrato: 'CPE1', fecha_cierre: '2026-12-20' }),
    ]
    const emparejadas = emparejarBajas([{ cpe: 'cpe1', fecha_baja: '2026-06-01' }], ventas)
    expect(emparejadas.map((e) => e.venta.id)).toEqual(['a'])
  })

  it('al reemplazar un Excel conserva las ventas con baja', () => {
    const anteriores = [
      { id: 'x', id_contrato: 'CPE1', carga_id: 'vieja', fecha_baja: '2026-11-01' },
      { id: 'y', id_contrato: 'CPE2', carga_id: 'vieja', fecha_baja: '2026-11-02' },
    ]
    const resultado = conservarBajas(
      [{ id_contrato: 'CPE1', carga_id: 'nueva' }],
      anteriores,
      'nueva'
    )
    expect(resultado).toEqual([
      { id_contrato: 'CPE1', carga_id: 'nueva', fecha_baja: '2026-11-01' },
      { id_contrato: 'CPE2', carga_id: 'nueva', fecha_baja: '2026-11-02' },
    ])
  })
})
