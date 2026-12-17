import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { parseExcelFile } from './parseExcel'

const OK = 'Contrato em Vigor'

function fila({ oferta = 'VIVA', estadoE = OK, estadoG = OK } = {}) {
  return {
    'Nome Agente': 'Agente de prueba',
    Oferta: oferta,
    CPE: 'CPE1',
    'Potência': 6.9,
    CUI: 'CUI1',
    SVA: 'Sem SVA',
    'Estado Ucloud E': estadoE,
    'Estado Ucloud G': estadoG,
    'Data de ativação E': '10/12/2026',
    'Tipo de conta': 'Débito Direto',
    'Faturação eletrónica': 'S',
  }
}

function fichero(filas) {
  const libro = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filas), 'h')
  const datos = XLSX.write(libro, { type: 'array', bookType: 'xlsx' })
  return { arrayBuffer: async () => datos }
}

describe('parseExcelFile — estado del gas', () => {
  it('un dual con los dos estados OK cuenta electricidad y gas', async () => {
    const r = await parseExcelFile(fichero([fila()]))
    expect(r.filas[0]).toMatchObject({ electricidad: true, gas: true, cui: 'CUI1' })
    expect(r.excluidosPorEstado).toBe(0)
  })

  it('un dual al que le falla cualquiera de los dos estados no se paga', async () => {
    const r = await parseExcelFile(
      fichero([
        fila({ estadoG: 'Recusado/Objectado' }),
        fila({ estadoG: '' }),
        fila({ estadoE: 'Recusado/Objectado' }),
      ])
    )
    expect(r.filas).toEqual([])
    expect(r.excluidosPorEstado).toBe(3)
  })

  it('un contrato solo de electricidad no depende del estado del gas', async () => {
    const r = await parseExcelFile(fichero([fila({ oferta: 'LEVE', estadoG: '' })]))
    expect(r.filas[0]).toMatchObject({ electricidad: true, gas: false })
    expect(r.excluidosPorEstado).toBe(0)
  })
})

describe('parseExcelFile — bajas', () => {
  it('recoge la baja aunque el contrato ya no esté en estado OK', async () => {
    const r = await parseExcelFile(
      fichero([
        {
          ...fila({ estadoE: 'Denúncia', estadoG: 'Denúncia' }),
          'Data de Baixa E': '20/12/2026',
          'Data de Baixa G': '15/12/2026',
        },
      ])
    )
    expect(r.filas).toEqual([])
    expect(r.bajas).toEqual([
      { cpe: 'CPE1', cui: 'CUI1', fecha_baja: '2026-12-15', fecha_alta: '2026-12-10' },
    ])
  })
})
