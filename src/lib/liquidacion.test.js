import { describe, expect, it } from 'vitest'
import { calcularContratos, proximaFechaPago, resumirPorPartner } from './liquidacion'

const config = {
  base_escalon_1: 26,
  base_escalon_2: 28,
  base_escalon_3: 30,
  umbral_escalon_1: 5,
  umbral_escalon_2: 12,
  bonus_dd: 4,
  bonus_fe: 1,
  sva_tarifa_baja: 10,
  sva_tarifa_alta: 14,
  sva_umbral_pct: 10,
  potencia_umbral_kva: 20.7,
  base_alta_potencia: 60,
}

const venta = (n, extra = {}) => ({
  id_partner: 'P1',
  periodo: '2026-10',
  id_contrato: 'CPE' + n,
  electricidad: true,
  gas: false,
  debito_directo: false,
  factura_electronica: false,
  sva: false,
  potencia_kva: 6.9,
  fecha_cierre: '2026-10-01',
  fecha_baja: null,
  ...extra,
})

const comisiones = [{ id_partner: 'P1', periodo: '2026-10', config_snapshot: config }]
const seis = () => Array.from({ length: 6 }, (_, i) => venta(i))
const pagadas = (ventas, importe) =>
  ventas.map((v) => ({
    id_partner: 'P1',
    periodo: '2026-10',
    id_contrato: v.id_contrato,
    importe,
  }))

function liquidar(ventas, lineas = [], fechaPago = '2026-12-20') {
  const contratos = calcularContratos({
    ventas,
    comisiones,
    lineas,
    fechaPago,
    diasMinimos: 30,
  })
  return resumirPorPartner(contratos)[0]
}

describe('liquidación', () => {
  it('el próximo pago es el día 20 del mes vigente o, si ya pasó, del siguiente', () => {
    expect(proximaFechaPago('2026-12-16')).toBe('2026-12-20')
    expect(proximaFechaPago('2026-12-20')).toBe('2026-12-20')
    expect(proximaFechaPago('2026-12-21')).toBe('2027-01-20')
  })

  it('solo entran los contratos activos con más de 30 días', () => {
    const r = liquidar([
      venta(1),
      venta(2, { fecha_cierre: '2026-11-20' }), // 30 días justos: todavía no
      venta(3, { fecha_baja: '2026-10-15' }),
    ])
    // La baja no cuenta: quedan 2 contratos a 26€.
    expect(r).toMatchObject({ proximo: 26, enEspera: 26, acumulado: 52, nActivos: 2, nBajas: 1 })
  })

  it('una baja de un contrato pagado resta en el siguiente pago, escalón incluido', () => {
    const ventas = seis()
    ventas[0].fecha_baja = '2026-11-15'
    const r = liquidar(ventas, pagadas(seis(), 28))
    // Cobró 168€; le corresponden 5 × 26 = 130€.
    expect(r).toMatchObject({ pagado: 168, proximo: -38, ajustesProximo: -38, acumulado: 130 })
  })

  it('lo ya pagado no se vuelve a pagar y una baja tardía no descuenta', () => {
    const ventas = seis()
    ventas[0].fecha_baja = '2027-03-01'
    expect(liquidar(ventas, pagadas(seis(), 28)).proximo).toBe(0)
  })

  it('no genera ajustes si en el mes se anulan entre sí', () => {
    const ventas = [venta(1, { debito_directo: true }), venta(2)]
    // Le corresponden 30€ y 26€, pero se pagaron 28€ por cada uno.
    const r = liquidar(ventas, pagadas(ventas, 28))
    expect(r.lineasProximo).toEqual([])
    expect(r).toMatchObject({ pagado: 56, proximo: 0 })
  })

  it('un contrato pagado que desaparece al reemplazar el Excel se descuenta', () => {
    const r = liquidar(seis().slice(1), pagadas(seis(), 28))
    expect(r.proximo).toBe(-38)
  })
})
