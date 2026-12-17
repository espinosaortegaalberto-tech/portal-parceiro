import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { guardarFechaBaja, obtenerVentasPeriodo } from '../lib/comisionesDb'
import { diasRegularizacion, duracionContrato, esRegularizacion } from '../lib/regularizaciones'
import { calcularDetalleVentas } from '../lib/calculoComisiones'

const PAGE_SIZE = 20
const N_COLUMNAS = 17

function formatEuros(valor) {
  return Number(valor).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })
}

function formatFecha(fecha) {
  return fecha ? fecha.split('-').reverse().join('/') : '—'
}

// Une cada venta con sus importes y con los datos del partner y de su carga.
function construirFilas(ventas, comisiones, cargas) {
  const porPartner = new Map()
  for (const venta of ventas) {
    const lista = porPartner.get(venta.id_partner) ?? []
    lista.push(venta)
    porPartner.set(venta.id_partner, lista)
  }
  const cargasPorId = new Map(cargas.map((c) => [c.id, c]))

  return comisiones
    .flatMap((comision) => {
      const config = comision.config_snapshot
      return calcularDetalleVentas(porPartner.get(comision.id_partner) ?? [], config).map(
        (detalle) => ({
          ...detalle,
          config,
          partner: comision.partners?.nombre_empresa ?? comision.id_partner,
          carga: cargasPorId.get(detalle.venta.carga_id),
        })
      )
    })
    .sort(
      (a, b) =>
        (b.venta.fecha_cierre ?? '').localeCompare(a.venta.fecha_cierre ?? '') ||
        a.partner.localeCompare(b.partner, 'es')
    )
}

// Recibe las filas de `comisiones` del periodo que se está viendo.
export default function TablaVentas({ comisiones }) {
  const [filas, setFilas] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [pagina, setPagina] = useState(0)
  const [idSeleccionada, setIdSeleccionada] = useState(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelado = false
    const periodo = comisiones[0]?.periodo

    async function cargar() {
      setError('')
      if (!periodo) {
        setFilas([])
        return
      }
      setLoading(true)
      try {
        const [ventas, cargas] = await Promise.all([
          obtenerVentasPeriodo(periodo),
          supabase
            .from('cargas')
            .select('id, nombre_fichero, fecha_carga, usuario')
            .eq('periodo', periodo),
        ])
        if (cargas.error) throw new Error('Error al leer las cargas: ' + cargas.error.message)
        if (!cancelado) setFilas(construirFilas(ventas, comisiones, cargas.data))
      } catch (err) {
        if (!cancelado) {
          setFilas([])
          setError(err.message)
        }
      } finally {
        if (!cancelado) setLoading(false)
      }
    }

    cargar()
    return () => {
      cancelado = true
    }
  }, [comisiones, version])

  const seleccionada = filas.find((f) => f.venta.id === idSeleccionada)

  async function guardarBaja(venta, fecha) {
    await guardarFechaBaja(venta, fecha)
    setVersion((v) => v + 1)
  }

  const filtradas = useMemo(() => {
    const texto = busqueda.trim().toLowerCase()
    if (!texto) return filas
    return filas.filter((f) =>
      [f.partner, f.venta.id_partner, f.venta.id_contrato, f.venta.cui].some((valor) =>
        String(valor ?? '')
          .toLowerCase()
          .includes(texto)
      )
    )
  }, [filas, busqueda])

  const totalPaginas = Math.max(1, Math.ceil(filtradas.length / PAGE_SIZE))
  // Si cambian los datos (otro periodo) puede sobrar la página en la que se estaba.
  const paginaActual = Math.min(pagina, totalPaginas - 1)
  const visibles = filtradas.slice(paginaActual * PAGE_SIZE, (paginaActual + 1) * PAGE_SIZE)

  return (
    <div className="card mt-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold tracking-tight text-navy">Detalle por venta</h3>
          <p className="text-xs text-gris-azul">Pulsa en una venta para ver sus datos.</p>
        </div>
        <input
          type="text"
          value={busqueda}
          onChange={(e) => {
            setBusqueda(e.target.value)
            setPagina(0)
          }}
          placeholder="Buscar por partner, CPE o CUI…"
          aria-label="Buscar venta"
          className="input max-w-xs"
        />
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-rojo/20 bg-rojo/10 px-3 py-2.5 text-sm text-rojo">
          {error}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[1400px] text-left text-sm">
          <thead>
            <tr>
              <th className="th-navy rounded-tl-xl" rowSpan={2}>
                Fecha alta
              </th>
              <th className="th-navy" rowSpan={2}>
                Partner
              </th>
              <th className="th-navy" rowSpan={2}>
                CPE / CUI
              </th>
              <th className="th-navy" rowSpan={2}>
                Fecha baja
              </th>
              <th className="th-navy text-right" rowSpan={2}>
                Duración (días)
              </th>
              <th className="th-navy text-center" rowSpan={2}>
                Regularización
              </th>
              <th
                className="th-navy border-l-2 border-naranja !bg-naranja/25 text-center"
                colSpan={5}
              >
                Electricidad
              </th>
              <th className="th-navy border-l-2 border-azul !bg-azul/25 text-center" colSpan={5}>
                Gas
              </th>
              <th className="th-navy rounded-tr-xl text-right" rowSpan={2}>
                Total venta
              </th>
            </tr>
            <tr>
              <th className="th-navy border-l-2 border-naranja text-right">Base</th>
              <th className="th-navy text-right">DD</th>
              <th className="th-navy text-right">FE</th>
              <th className="th-navy text-right">SVA</th>
              <th className="th-navy text-right">Total luz</th>
              <th className="th-navy border-l-2 border-azul text-right">Base</th>
              <th className="th-navy text-right">DD</th>
              <th className="th-navy text-right">FE</th>
              <th className="th-navy text-right">SVA</th>
              <th className="th-navy text-right">Total gas</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={N_COLUMNAS} className="px-3 py-6 text-center text-gris-azul">
                  Cargando…
                </td>
              </tr>
            ) : visibles.length === 0 ? (
              <tr>
                <td colSpan={N_COLUMNAS} className="px-3 py-6 text-center text-gris-azul">
                  No hay ventas que mostrar.
                </td>
              </tr>
            ) : (
              visibles.map((fila) => (
                <tr
                  key={fila.venta.id}
                  onClick={() => setIdSeleccionada(fila.venta.id)}
                  className="cursor-pointer border-b border-gris-azul/10 hover:bg-peach/50"
                >
                  <td className="px-3 py-2">{formatFecha(fila.venta.fecha_cierre)}</td>
                  <td className="px-3 py-2 font-medium">
                    <button type="button" className="text-left text-azul hover:underline">
                      {fila.partner}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {fila.venta.electricidad && <div>{fila.venta.id_contrato}</div>}
                    {fila.venta.gas && fila.venta.cui && (
                      <div className="text-gris-azul">{fila.venta.cui}</div>
                    )}
                  </td>
                  <td className="px-3 py-2">{formatFecha(fila.venta.fecha_baja)}</td>
                  <td className="px-3 py-2 text-right">{duracionContrato(fila.venta) ?? '—'}</td>
                  <td className="px-3 py-2 text-center">
                    {esRegularizacion(fila.venta, fila.config) ? (
                      <span className="badge-ko">Sí</span>
                    ) : (
                      'No'
                    )}
                  </td>
                  <Importes detalle={fila.luz} borde="border-naranja/30" />
                  <Importes detalle={fila.gas} borde="border-azul/30" />
                  <td className="px-3 py-2 text-right font-semibold">{formatEuros(fila.total)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-gris-azul">
        <span>
          {filtradas.length} {filtradas.length === 1 ? 'venta' : 'ventas'}
        </span>
        <div className="flex items-center gap-3">
          <button
            onClick={() => setPagina(Math.max(0, paginaActual - 1))}
            disabled={paginaActual === 0}
            className="btn-pagination"
          >
            Anterior
          </button>
          <span>
            Página {paginaActual + 1} de {totalPaginas}
          </span>
          <button
            onClick={() => setPagina(Math.min(totalPaginas - 1, paginaActual + 1))}
            disabled={paginaActual + 1 >= totalPaginas}
            className="btn-pagination"
          >
            Siguiente
          </button>
        </div>
      </div>

      {seleccionada && (
        <FichaVenta
          key={seleccionada.venta.id}
          fila={seleccionada}
          onGuardarBaja={guardarBaja}
          onCerrar={() => setIdSeleccionada(null)}
        />
      )}
    </div>
  )
}

// Las cinco celdas de un suministro; con guiones si la venta no lo incluye.
function Importes({ detalle, borde }) {
  return ['base', 'dd', 'fe', 'sva', 'total'].map((campo) => (
    <td
      key={campo}
      className={`px-3 py-2 text-right ${campo === 'base' ? `border-l-2 ${borde}` : ''} ${
        campo === 'total' ? 'font-semibold' : ''
      }`}
    >
      {detalle ? formatEuros(detalle[campo]) : '—'}
    </td>
  ))
}

function FichaVenta({ fila, onGuardarBaja, onCerrar }) {
  const { venta, luz, gas, total, resumen, config, altaPotencia, carga, partner } = fila
  const ddGas = venta.debito_directo_gas ?? venta.debito_directo
  const feGas = venta.factura_electronica_gas ?? venta.factura_electronica

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy/60 p-4 backdrop-blur-sm"
      onClick={onCerrar}
    >
      <div
        role="dialog"
        aria-label="Detalle de la venta"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-navy/5 bg-white p-6 shadow-[0_20px_60px_-12px_rgba(0,28,52,0.35)] sm:p-8"
      >
        <h2 className="text-xl font-bold tracking-tight text-navy">Detalle de la venta</h2>
        <p className="mb-5 text-sm text-gris-azul">
          {partner} ({venta.id_partner})
        </p>

        <dl className="mb-5 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <Dato etiqueta="Fecha de la venta" valor={formatFecha(venta.fecha_cierre)} />
          <Dato etiqueta="Periodo" valor={venta.periodo} />
          <Dato
            etiqueta="Suministro"
            valor={
              venta.electricidad && venta.gas
                ? 'Electricidad y gas'
                : venta.gas
                  ? 'Gas'
                  : 'Electricidad'
            }
          />
          <Dato etiqueta="Origen" valor={carga?.nombre_fichero ?? '—'} />
          <Dato
            etiqueta="Registrada el"
            valor={venta.created_at ? new Date(venta.created_at).toLocaleString('es-ES') : '—'}
          />
          <Dato etiqueta="Registrada por" valor={carga?.usuario ?? '—'} />
          <Dato etiqueta="SVA" valor={venta.sva ? 'Sí' : 'No'} />
        </dl>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {luz && (
            <Suministro
              titulo="Electricidad"
              borde="border-naranja/40"
              datos={[
                ['CPE', venta.id_contrato],
                [
                  'Potencia',
                  venta.potencia_kva != null
                    ? `${Number(venta.potencia_kva).toLocaleString('es-ES')} kVA`
                    : '—',
                ],
                ['Débito directo', venta.debito_directo ? 'Sí' : 'No'],
                ['Factura electrónica', venta.factura_electronica ? 'Sí' : 'No'],
              ]}
              detalle={luz}
              explicacionBase={
                altaPotencia
                  ? `Base de alta potencia (más de ${Number(config.potencia_umbral_kva).toLocaleString('es-ES')} kVA).`
                  : `Escalón ${resumen.escalon_luz}. Contratos de electricidad del partner en el mes: ${resumen.n_contratos_luz}.`
              }
              pctSva={resumen.pct_sva_luz}
              llevaSva={venta.sva}
            />
          )}
          {gas && (
            <Suministro
              titulo="Gas"
              borde="border-azul/40"
              datos={[
                ['CUI', venta.cui ?? '—'],
                ['Débito directo', ddGas ? 'Sí' : 'No'],
                ['Factura electrónica', feGas ? 'Sí' : 'No'],
              ]}
              detalle={gas}
              explicacionBase={`Escalón ${resumen.escalon_gas}. Contratos de gas del partner en el mes: ${resumen.n_contratos_gas}.`}
              pctSva={resumen.pct_sva_gas}
              llevaSva={venta.sva}
            />
          )}
        </div>

        <BajaContrato venta={venta} config={config} onGuardar={onGuardarBaja} />

        <div className="mt-5 flex items-center justify-between">
          <p className="text-navy">
            Total de la venta:{' '}
            <strong className="text-xl text-naranja">{formatEuros(total)}</strong>
          </p>
          <button type="button" onClick={onCerrar} className="btn-secondary">
            Cerrar
          </button>
        </div>
      </div>
    </div>
  )
}

function BajaContrato({ venta, config, onGuardar }) {
  const [fecha, setFecha] = useState(venta.fecha_baja ?? '')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')

  const duracion = duracionContrato(venta)

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setAviso('')
    if (fecha && venta.fecha_cierre && fecha < venta.fecha_cierre) {
      setError('La fecha de baja no puede ser anterior a la de alta.')
      return
    }
    setGuardando(true)
    try {
      await onGuardar(venta, fecha)
      setAviso('Guardado. El efecto en lo que se paga se ve en "Pagos a partners".')
    } catch (err) {
      setError(err.message)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-5 rounded-xl bg-peach/50 p-4 text-sm text-navy">
      <div className="flex flex-wrap items-end gap-3">
        <label>
          <span className="field-label">Fecha de baja</span>
          <input
            type="date"
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
            className="input"
          />
        </label>
        <button type="submit" disabled={guardando} className="btn-primary">
          {guardando ? 'Guardando…' : 'Guardar baja'}
        </button>
      </div>
      <p className="mt-2 text-xs text-gris-azul">
        {venta.fecha_baja
          ? `Duración: ${duracion} días. Regularización: ${esRegularizacion(venta, config) ? 'Sí' : 'No'}.`
          : `Activo${duracion === null ? '' : ` desde hace ${duracion} días`}. Si se da de baja antes de ${diasRegularizacion(config)} días, se regulariza.`}
      </p>
      {error && <p className="mt-2 text-rojo">{error}</p>}
      {aviso && <p className="mt-2 font-medium">{aviso}</p>}
    </form>
  )
}

function Dato({ etiqueta, valor }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-gris-azul">{etiqueta}</dt>
      <dd className="break-words font-medium text-navy">{valor}</dd>
    </div>
  )
}

function Suministro({ titulo, borde, datos, detalle, explicacionBase, pctSva, llevaSva }) {
  const importes = [
    ['Base', detalle.base],
    ['Débito directo', detalle.dd],
    ['Factura electrónica', detalle.fe],
    ['SVA', detalle.sva],
  ]

  return (
    <section className={`rounded-xl border p-4 text-sm text-navy ${borde}`}>
      <h3 className="mb-2 font-bold">{titulo}</h3>
      {datos.map(([etiqueta, valor]) => (
        <p key={etiqueta} className="flex justify-between gap-3">
          <span className="text-gris-azul">{etiqueta}</span>
          <span className="break-all text-right">{valor}</span>
        </p>
      ))}
      <div className="mt-3 border-t border-gris-azul/20 pt-3">
        {importes.map(([etiqueta, valor]) => (
          <p key={etiqueta} className="flex justify-between gap-3">
            <span>{etiqueta}</span>
            <span>{formatEuros(valor)}</span>
          </p>
        ))}
        <p className="mt-1 flex justify-between gap-3 font-semibold">
          <span>Total</span>
          <span>{formatEuros(detalle.total)}</span>
        </p>
      </div>
      <p className="mt-2 text-xs text-gris-azul">
        {explicacionBase}
        {llevaSva &&
          ` SVA en el ${Number(pctSva).toLocaleString('es-ES', { maximumFractionDigits: 1 })}% de los contratos del mes.`}
      </p>
    </section>
  )
}
