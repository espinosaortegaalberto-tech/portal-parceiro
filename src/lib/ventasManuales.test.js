import { describe, expect, it } from 'vitest'
import { descontarVentasManuales } from './ventasManuales'

const dual = { id_contrato: 'CPE1', cui: 'CUI1', electricidad: true, gas: true }

describe('descontarVentasManuales', () => {
  it('si solo se registró a mano la electricidad, conserva el gas de la fila dual', () => {
    const r = descontarVentasManuales(
      [dual],
      [{ id_contrato: 'cpe1', electricidad: true, gas: false }]
    )
    expect(r.filas).toEqual([{ ...dual, electricidad: false }])
    expect(r).toMatchObject({ nOmitidas: 0, nParciales: 1 })
  })

  it('reconoce el gas por su CUI aunque el CPE no coincida', () => {
    const r = descontarVentasManuales(
      [dual],
      [{ id_contrato: 'CUI1', cui: 'CUI1', electricidad: false, gas: true }]
    )
    expect(r.filas).toEqual([{ ...dual, gas: false, cui: null }])
  })

  it('omite la fila cuando los dos suministros ya estaban registrados', () => {
    const r = descontarVentasManuales(
      [dual],
      [{ id_contrato: 'CPE1', cui: 'CUI1', electricidad: true, gas: true }]
    )
    expect(r.filas).toEqual([])
    expect(r.nOmitidas).toBe(1)
  })

  it('no toca las filas sin coincidencias', () => {
    const r = descontarVentasManuales(
      [dual],
      [{ id_contrato: 'OTRO', cui: 'OTRO', electricidad: true, gas: true }]
    )
    expect(r.filas).toEqual([dual])
    expect(r).toMatchObject({ nOmitidas: 0, nParciales: 0 })
  })
})
