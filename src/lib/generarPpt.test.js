import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { datosPpt, nombreFichero, rellenarPlantilla } from './generarPpt'

const linea = (periodo, estado = 'a_pagar') => ({ periodo, estado })
const partner = (extra = {}) => ({
  nombre: 'Partner de prueba',
  proximo: 1234.5,
  contratosPorPeriodo: { '2026-09': 4, '2026-10': 6, '2026-11': 9 },
  lineasProximo: [linea('2026-10'), linea('2026-10')],
  ...extra,
})
const plantilla = () =>
  new Uint8Array(readFileSync(new URL('../assets/plantilla-comissoes.pptx', import.meta.url)))

describe('datosPpt', () => {
  it('resume un pago de un solo mes', () => {
    const datos = datosPpt(partner())
    expect(datos).toMatchObject({ meses: 'outubro/2026', brutas: 6, validadas: 2 })
    expect(datos.valor.replace(/\s/g, ' ')).toBe('1 234,50')
  })

  it('une varios meses en orden y no cuenta los ajustes de otros', () => {
    const lineasProximo = [linea('2026-11'), linea('2026-09', 'pagado'), linea('2026-10')]
    expect(datosPpt(partner({ lineasProximo }))).toMatchObject({
      meses: 'outubro/2026 e novembro/2026',
      brutas: 15,
      validadas: 2,
    })
  })

  it('usa el mes de los ajustes cuando no hay otra cosa que pagar', () => {
    const lineasProximo = [linea('2026-09', 'pagado')]
    expect(datosPpt(partner({ lineasProximo }))).toMatchObject({
      meses: 'setembro/2026',
      brutas: 4,
      validadas: 0,
    })
  })
})

describe('rellenarPlantilla', () => {
  it('sustituye todos los marcadores salvo el n.º de encomenda', () => {
    const original = unzipSync(plantilla())
    const ficheros = unzipSync(rellenarPlantilla(plantilla(), datosPpt(partner())))
    const xml = strFromU8(ficheros['ppt/slides/slide1.xml'])
    expect(xml.match(/\[[^\]<]*\]/g)).toEqual(['[número]'])
    expect(xml.match(/outubro\/2026/g)).toHaveLength(2)
    expect(Object.keys(ficheros)).toEqual(Object.keys(original))
  })
})

describe('nombreFichero', () => {
  it('quita los caracteres que Windows no admite', () => {
    expect(nombreFichero('A/B: "C"', ['2026-10'])).toBe('Repsol_Comissões_A B C_2026-10.pptx')
  })
})
