// PPT mensual (en portugués) con el resumen de lo que un partner debe facturar.
// Se rellena la plantilla corporativa sustituyendo sus marcadores [entre corchetes];
// el n.º de encomenda no está en el portal, así que [número] se deja para completar a mano.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import plantillaUrl from '../assets/plantilla-comissoes.pptx?url'

const DIAPOSITIVA = 'ppt/slides/slide1.xml'
const TIPO_PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
const MESES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
]

function nombrePeriodo(periodo) {
  const [anio, mes] = periodo.split('-')
  return `${MESES[Number(mes) - 1]}/${anio}`
}

function unirLista(textos) {
  if (textos.length < 2) return textos.join('')
  return `${textos.slice(0, -1).join(', ')} e ${textos.at(-1)}`
}

// Datos del próximo pago de un partner (elemento de `resumirPorPartner`).
//   - meses: los de los contratos que se pagan; los de ajustes solo si no hay otros.
//   - brutas: contratos guardados de esos meses. validadas: los que entran en el pago.
export function datosPpt(partner) {
  const validadas = partner.lineasProximo.filter((c) => c.estado === 'a_pagar')
  const lineas = validadas.length > 0 ? validadas : partner.lineasProximo
  const periodos = [...new Set(lineas.map((c) => c.periodo))].sort()

  return {
    periodos,
    meses: unirLista(periodos.map(nombrePeriodo)),
    brutas: periodos.reduce((acc, p) => acc + (partner.contratosPorPeriodo[p] ?? 0), 0),
    validadas: validadas.length,
    valor: partner.proximo.toLocaleString('pt-PT', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
      useGrouping: 'always',
    }),
  }
}

// Recibe y devuelve el .pptx como Uint8Array.
export function rellenarPlantilla(plantilla, datos) {
  const ficheros = unzipSync(plantilla)
  let xml = strFromU8(ficheros[DIAPOSITIVA])

  for (const [marcador, valor] of [
    ['[mês/ano]', datos.meses],
    ['[vendas brutas]', datos.brutas],
    ['[vendas validadas]', datos.validadas],
    ['[valor]', datos.valor],
  ]) {
    if (!xml.includes(marcador)) {
      throw new Error(`La plantilla del PPT no contiene el marcador ${marcador}.`)
    }
    xml = xml.replaceAll(marcador, String(valor))
  }

  ficheros[DIAPOSITIVA] = strToU8(xml)
  return zipSync(ficheros)
}

export function nombreFichero(nombre, periodos) {
  const limpio = nombre.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()
  return `Repsol_Comissões_${limpio}_${periodos.join('_')}.pptx`
}

export async function descargarPpt(partner) {
  const respuesta = await fetch(plantillaUrl)
  if (!respuesta.ok) throw new Error('No se ha podido cargar la plantilla del PPT.')

  const datos = datosPpt(partner)
  const contenido = rellenarPlantilla(new Uint8Array(await respuesta.arrayBuffer()), datos)

  const url = URL.createObjectURL(new Blob([contenido], { type: TIPO_PPTX }))
  const enlace = document.createElement('a')
  enlace.href = url
  enlace.download = nombreFichero(partner.nombre, datos.periodos)
  enlace.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
