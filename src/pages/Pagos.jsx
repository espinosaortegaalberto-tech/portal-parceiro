import { Fragment, useEffect, useState } from 'react'
import * as XLSX from 'xlsx'
import { anularPago, cargarLiquidacion, registrarPago } from '../lib/liquidacionDb'
import { descargarPpt } from '../lib/generarPpt'

const PAGE_SIZE = 20

function formatEuros(valor) {
  return Number(valor).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })
}

function formatFecha(fecha) {
  return fecha ? fecha.split('-').reverse().join('/') : '—'
}

const rojoSiNegativo = (valor) => (Number(valor) < 0 ? 'text-rojo' : '')

export default function Pagos() {
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [procesando, setProcesando] = useState(false)
  const [abierto, setAbierto] = useState(null)

  useEffect(() => {
    let cancelado = false
    cargarLiquidacion()
      .then((d) => !cancelado && setDatos(d))
      .catch((err) => !cancelado && setError(err.message))
    return () => {
      cancelado = true
    }
  }, [])

  // Ejecuta una escritura y vuelve a leer el estado de pagos.
  async function ejecutar(accion) {
    setProcesando(true)
    setError('')
    try {
      await accion()
      setDatos(await cargarLiquidacion())
    } catch (err) {
      setError(err.message)
    } finally {
      setProcesando(false)
    }
  }

  function marcarPagado(partner) {
    return ejecutar(async () => {
      // Se vuelve a calcular justo antes de pagar, por si algo ha cambiado.
      const actual = await cargarLiquidacion()
      const vigente = actual.partners.find((p) => p.idPartner === partner.idPartner)
      if (!vigente || vigente.proximo !== partner.proximo) {
        setDatos(actual)
        throw new Error('El importe ha cambiado desde que se mostró. Revísalo y vuelve a marcarlo.')
      }
      await registrarPago(vigente)
    })
  }

  async function generarPpt(partner) {
    setError('')
    try {
      await descargarPpt(partner)
    } catch (err) {
      setError('Error al generar el PPT: ' + err.message)
    }
  }

  const texto = busqueda.trim().toLowerCase()
  const coincide = (nombre, id) => !texto || `${nombre} ${id}`.toLowerCase().includes(texto)

  const partners = (datos?.partners ?? []).filter((p) => coincide(p.nombre, p.idPartner))
  const proximos = partners.filter((p) => p.lineasProximo.length > 0)
  const pagos = (datos?.pagos ?? []).filter((p) => coincide(p.nombre, p.id_partner))
  const sumar = (lista, campo) => lista.reduce((acc, p) => acc + Number(p[campo]), 0)

  function exportarExcel() {
    setError('')
    if (proximos.length === 0) {
      setError('No hay nada pendiente para el próximo pago.')
      return
    }
    const datosHoja = proximos.map((p) => ({
      'Código partner': p.idPartner,
      'Nombre partner': p.nombre,
      'Fecha de pago': formatFecha(datos.fechaPago),
      'Importe comisión a pagar': p.proximo,
      Comisión: p.comisionProximo,
      'Ajustes y regularizaciones': p.ajustesProximo,
    }))
    const hoja = XLSX.utils.json_to_sheet(datosHoja)
    // Columnas D, E y F en formato moneda euro.
    for (let fila = 2; fila <= datosHoja.length + 1; fila += 1) {
      for (const columna of ['D', 'E', 'F']) {
        const celda = hoja[`${columna}${fila}`]
        if (celda) celda.z = '#,##0.00" €"'
      }
    }
    const libro = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(libro, hoja, 'Pagos')
    XLSX.writeFile(libro, 'Repsol_Comissões_Pagamento_Parceiros.xlsx')
  }

  return (
    <div>
      <h2 className="mb-6 text-2xl font-bold tracking-tight text-navy">Pagos de comisiones a partners</h2>

      {error && (
        <div className="mb-4 rounded-xl border border-rojo/20 bg-rojo/10 px-3 py-2.5 text-sm text-rojo">
          {error}
        </div>
      )}

      {!datos ? (
        !error && <p className="text-gris-azul">Cargando…</p>
      ) : (
        <>
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Tarjeta
              etiqueta={`Próximo pago (${formatFecha(datos.fechaPago)})`}
              valor={sumar(datos.partners, 'proximo')}
            />
            <Tarjeta etiqueta="Pagado acumulado" valor={sumar(datos.partners, 'pagado')} />
            <Tarjeta
              etiqueta={`En espera (hasta ${datos.diasMinimos} días)`}
              valor={sumar(datos.partners, 'enEspera')}
            />
          </div>

          <div className="card-tight mb-4 flex flex-wrap gap-3">
            <input
              type="text"
              placeholder="Buscar por nombre o código de partner…"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="input max-w-xs"
            />
          </div>

          <Tabla
            titulo="Acumulado por partner"
            ayuda="Comisión acumulada = pagado + en espera + próximo pago."
            filas={partners}
            vacio="Todavía no hay contratos."
            minimo="min-w-[900px]"
            cabeceras={[
              'Partner',
              'Contratos',
              'Activos',
              'De baja',
              'Comisión acumulada',
              'Pagado',
              'En espera',
              'Próximo pago',
            ]}
            fila={(p) => (
              <tr key={p.idPartner} className="border-b border-gris-azul/10 hover:bg-peach/50">
                <td className="px-4 py-3 font-medium">{p.nombre}</td>
                <td className="px-4 py-3 text-right">{p.nContratos}</td>
                <td className="px-4 py-3 text-right">{p.nActivos}</td>
                <td className="px-4 py-3 text-right">{p.nBajas}</td>
                <td className="px-4 py-3 text-right font-semibold">{formatEuros(p.acumulado)}</td>
                <td className="px-4 py-3 text-right">{formatEuros(p.pagado)}</td>
                <td className="px-4 py-3 text-right">{formatEuros(p.enEspera)}</td>
                <td className={`px-4 py-3 text-right ${rojoSiNegativo(p.proximo)}`}>
                  {formatEuros(p.proximo)}
                </td>
              </tr>
            )}
          />

          <Tabla
            titulo={`Pendiente para el próximo pago: ${formatFecha(datos.fechaPago)}`}
            ayuda={`Contratos activos con más de ${datos.diasMinimos} días a esa fecha, más los ajustes de contratos ya pagados. Pulsa en un partner para ver sus contratos.`}
            accion={
              <button onClick={exportarExcel} className="btn-secondary">
                Exportar a Excel
              </button>
            }
            filas={proximos}
            vacio="No hay nada pendiente para el próximo pago."
            minimo="min-w-[800px]"
            cabeceras={[
              'Partner',
              'Contratos',
              'Comisión',
              'Ajustes y regularizaciones',
              'Total a pagar',
              'Acciones',
            ]}
            fila={(p) => (
              <Fragment key={p.idPartner}>
                <tr className="border-b border-gris-azul/10 hover:bg-peach/50">
                  <td className="px-4 py-3 font-medium">
                    <button
                      type="button"
                      onClick={() => setAbierto(abierto === p.idPartner ? null : p.idPartner)}
                      className="text-left text-azul hover:underline"
                    >
                      {p.nombre}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-right">{p.lineasProximo.length}</td>
                  <td className="px-4 py-3 text-right">{formatEuros(p.comisionProximo)}</td>
                  <td className={`px-4 py-3 text-right ${rojoSiNegativo(p.ajustesProximo)}`}>
                    {formatEuros(p.ajustesProximo)}
                  </td>
                  <td className={`px-4 py-3 text-right font-semibold ${rojoSiNegativo(p.proximo)}`}>
                    {formatEuros(p.proximo)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {p.proximo < 0 ? (
                      <span className="text-xs text-gris-azul">Se compensa en próximos pagos</span>
                    ) : (
                      <div className="flex justify-end gap-3">
                        <button onClick={() => generarPpt(p)} className="btn-ghost">
                          Descargar PPT
                        </button>
                        <button
                          onClick={() => marcarPagado(p)}
                          disabled={procesando}
                          className="btn-ghost"
                        >
                          Marcar pagado
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
                {abierto === p.idPartner &&
                  p.lineasProximo.map((c) => (
                    <tr
                      key={`${c.periodo}|${c.idContrato}`}
                      className="border-b border-gris-azul/10 bg-peach/30 text-xs"
                    >
                      <td className="py-2 pl-8 pr-4" colSpan={2}>
                        {c.idContrato} · {c.periodo}
                      </td>
                      <td className="px-4 py-2" colSpan={2}>
                        {c.concepto}
                        {c.fechaAlta && ` · alta ${formatFecha(c.fechaAlta)}`}
                        {c.fechaBaja && ` · baja ${formatFecha(c.fechaBaja)}`}
                      </td>
                      <td className={`px-4 py-2 text-right ${rojoSiNegativo(c.importeProximo)}`}>
                        {formatEuros(c.importeProximo)}
                      </td>
                      <td />
                    </tr>
                  ))}
              </Fragment>
            )}
          />

          <Tabla
            titulo="Pagos realizados"
            filas={pagos}
            vacio="Todavía no se ha registrado ningún pago."
            minimo="min-w-[600px]"
            cabeceras={['Partner', 'Fecha de pago', 'Importe', 'Acciones']}
            fila={(p) => (
              <tr key={p.id} className="border-b border-gris-azul/10 hover:bg-peach/50">
                <td className="px-4 py-3 font-medium">{p.nombre}</td>
                <td className="px-4 py-3 text-right">{formatFecha(p.fecha_pago)}</td>
                <td className={`px-4 py-3 text-right ${rojoSiNegativo(p.importe)}`}>
                  {formatEuros(p.importe)}
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    onClick={() => ejecutar(() => anularPago(p.id))}
                    disabled={procesando}
                    className="btn-ghost !text-gris-azul"
                  >
                    Anular
                  </button>
                </td>
              </tr>
            )}
          />
        </>
      )}
    </div>
  )
}

function Tarjeta({ etiqueta, valor }) {
  return (
    <div className="card-tight">
      <p className="text-xs font-medium uppercase tracking-wide text-gris-azul">{etiqueta}</p>
      <p className={`text-2xl font-bold tracking-tight ${valor < 0 ? 'text-rojo' : 'text-navy'}`}>
        {formatEuros(valor)}
      </p>
    </div>
  )
}

// Tabla paginada. La primera columna va a la izquierda y el resto a la derecha.
function Tabla({ titulo, ayuda, accion, cabeceras, filas, fila, vacio, minimo }) {
  const [pagina, setPagina] = useState(0)
  const totalPaginas = Math.max(1, Math.ceil(filas.length / PAGE_SIZE))
  const actual = Math.min(pagina, totalPaginas - 1)

  return (
    <section className="mb-8">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold tracking-tight text-navy">{titulo}</h3>
          {ayuda && <p className="text-xs text-gris-azul">{ayuda}</p>}
        </div>
        {accion}
      </div>
      <div className="table-card overflow-x-auto">
        <table className={`w-full text-left text-sm ${minimo}`}>
          <thead>
            <tr>
              {cabeceras.map((c, i) => (
                <th key={c} className={`th-navy ${i > 0 ? '!text-right' : ''}`}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.length === 0 ? (
              <tr>
                <td colSpan={cabeceras.length} className="px-4 py-8 text-center text-gris-azul">
                  {vacio}
                </td>
              </tr>
            ) : (
              filas.slice(actual * PAGE_SIZE, (actual + 1) * PAGE_SIZE).map(fila)
            )}
          </tbody>
        </table>
      </div>
      {totalPaginas > 1 && (
        <div className="mt-3 flex items-center justify-end gap-3 text-sm text-navy">
          <button
            onClick={() => setPagina(actual - 1)}
            disabled={actual === 0}
            className="btn-pagination"
          >
            Anterior
          </button>
          <span>
            Página {actual + 1} de {totalPaginas}
          </span>
          <button
            onClick={() => setPagina(actual + 1)}
            disabled={actual + 1 >= totalPaginas}
            className="btn-pagination"
          >
            Siguiente
          </button>
        </div>
      )}
    </section>
  )
}
