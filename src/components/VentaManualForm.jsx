import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { CARGA_MANUAL, recalcularComisiones } from '../lib/comisionesDb'
import { normalizarCodigo } from '../lib/ventasManuales'

const ventaVacia = {
  electricidad: true,
  cpe: '',
  potencia: '',
  ddLuz: false,
  feLuz: false,
  gas: false,
  cui: '',
  ddGas: false,
  feGas: false,
  sva: false,
}

function fechaHoy() {
  const hoy = new Date()
  const mes = String(hoy.getMonth() + 1).padStart(2, '0')
  const dia = String(hoy.getDate()).padStart(2, '0')
  return `${hoy.getFullYear()}-${mes}-${dia}`
}

function formatEuros(valor) {
  return Number(valor).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })
}

const FALTA_MIGRACION_GAS =
  'Para registrar ventas de gas falta ejecutar en Supabase las migraciones 009 y 010.'

// ¿Hay ya en el periodo una venta con este código para ese suministro?
async function comprobarRepetida(periodo, columna, codigo, suministro, etiqueta) {
  const { data, error } = await supabase
    .from('ventas')
    .select('id')
    .eq('periodo', periodo)
    .eq(columna, codigo)
    .eq(suministro, true)
    .limit(1)
  if (error) {
    if (columna === 'cui') throw new Error(FALTA_MIGRACION_GAS)
    throw new Error(`Error al comprobar el ${etiqueta}: ` + error.message)
  }
  if (data.length > 0) throw new Error(`Ya hay una venta con el ${etiqueta} ${codigo} en ${periodo}.`)
}

// Inserta una venta manual y recalcula la comisión del partner en ese mes.
async function guardarVenta({ partner, fecha, venta }) {
  const periodo = fecha.slice(0, 7)
  const cpe = venta.electricidad ? normalizarCodigo(venta.cpe) : ''
  const cui = venta.gas ? normalizarCodigo(venta.cui) : ''

  const { data: comision, error: errComision } = await supabase
    .from('comisiones')
    .select('estado_pago')
    .eq('id_partner', partner.id)
    .eq('periodo', periodo)
    .maybeSingle()
  if (errComision) throw new Error('Error al comprobar la comisión: ' + errComision.message)
  if (comision?.estado_pago === 'pagado') {
    throw new Error(
      `La comisión de ${partner.nombre_empresa} para ${periodo} ya está pagada. ` +
        'Márcala como pendiente en "Pagos a partners" antes de añadir ventas.'
    )
  }

  if (cpe) await comprobarRepetida(periodo, 'id_contrato', cpe, 'electricidad', 'CPE')
  if (cui) await comprobarRepetida(periodo, 'cui', cui, 'gas', 'CUI')

  const { data: cargas, error: errCargas } = await supabase
    .from('cargas')
    .select('id')
    .eq('periodo', periodo)
    .eq('nombre_fichero', CARGA_MANUAL)
    .limit(1)
  if (errCargas) throw new Error('Error al preparar la venta: ' + errCargas.message)

  let cargaId = cargas[0]?.id
  const cargaNueva = !cargaId
  if (cargaNueva) {
    const { data: userData } = await supabase.auth.getUser()
    const { data: nueva, error: errNueva } = await supabase
      .from('cargas')
      .insert({
        periodo,
        nombre_fichero: CARGA_MANUAL,
        n_filas: 0,
        usuario: userData?.user?.email ?? null,
      })
      .select('id')
      .single()
    if (errNueva) throw new Error('Error al preparar la venta: ' + errNueva.message)
    cargaId = nueva.id
  }

  const { data: insertada, error: errVenta } = await supabase
    .from('ventas')
    .insert({
      id_partner: partner.id,
      carga_id: cargaId,
      periodo,
      id_contrato: cpe || cui,
      fecha_cierre: fecha,
      electricidad: venta.electricidad,
      gas: venta.gas,
      potencia_kva: venta.electricidad ? Number(venta.potencia) : null,
      debito_directo: venta.electricidad && venta.ddLuz,
      factura_electronica: venta.electricidad && venta.feLuz,
      ...(venta.gas && {
        cui,
        debito_directo_gas: venta.ddGas,
        factura_electronica_gas: venta.feGas,
      }),
      sva: venta.sva,
    })
    .select('id')
    .single()

  if (errVenta) {
    if (cargaNueva) await supabase.from('cargas').delete().eq('id', cargaId)
    if (/_gas|'cui'/.test(errVenta.message)) throw new Error(FALTA_MIGRACION_GAS)
    throw new Error('Error al guardar la venta: ' + errVenta.message)
  }

  try {
    const [calculada] = await recalcularComisiones(periodo, { idPartner: partner.id })
    return { periodo, total: calculada.total_comision }
  } catch (err) {
    // Sin comisión recalculada no dejamos la venta suelta: se podría duplicar al reintentar.
    await supabase.from('ventas').delete().eq('id', insertada.id)
    throw err
  }
}

export default function VentaManualForm({ onGuardada, onCerrar }) {
  const [busqueda, setBusqueda] = useState('')
  const [resultados, setResultados] = useState([])
  const [partner, setPartner] = useState(null)
  const [fecha, setFecha] = useState(fechaHoy)
  const [venta, setVenta] = useState(ventaVacia)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [exito, setExito] = useState('')

  // Buscador de partners activos (puede haber miles: solo se traen 20).
  useEffect(() => {
    if (partner) return undefined
    let cancelado = false

    const temporizador = setTimeout(async () => {
      let query = supabase
        .from('partners')
        .select('id, nombre_empresa')
        .eq('estado', 'activo')
        .order('nombre_empresa')
        .limit(20)

      const texto = busqueda.replace(/[,()"\\]/g, ' ').trim()
      if (texto) query = query.or(`nombre_empresa.ilike.%${texto}%,id.ilike.%${texto}%`)

      const { data, error: err } = await query
      if (cancelado) return
      if (err) setError('Error al buscar partners: ' + err.message)
      else setResultados(data)
    }, 250)

    return () => {
      cancelado = true
      clearTimeout(temporizador)
    }
  }, [busqueda, partner])

  function cambiar(campo, valor) {
    setVenta((prev) => ({ ...prev, [campo]: valor }))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setExito('')

    if (!partner) return setError('Selecciona el partner que ha hecho la venta.')
    if (!fecha) return setError('Indica la fecha de la venta.')
    if (!venta.electricidad && !venta.gas) {
      return setError('Marca electricidad, gas o ambos.')
    }
    if (venta.electricidad && !(Number(venta.potencia) > 0)) {
      return setError('Indica la potencia contratada (kVA) de la electricidad.')
    }
    if (venta.electricidad && !normalizarCodigo(venta.cpe)) {
      return setError('Indica el CPE de la electricidad.')
    }
    if (venta.gas && !normalizarCodigo(venta.cui)) {
      return setError('Indica el CUI del gas.')
    }

    setSaving(true)
    try {
      const { periodo, total } = await guardarVenta({ partner, fecha, venta })
      setExito(
        `Venta registrada. ${partner.nombre_empresa} acumula ${formatEuros(total)} de comisión en ${periodo}.`
      )
      setVenta(ventaVacia)
      setPartner(null)
      setBusqueda('')
      onGuardada(periodo)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/60 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-navy/5 bg-white p-6 shadow-[0_20px_60px_-12px_rgba(0,28,52,0.35)] sm:p-8">
        <h2 className="mb-5 text-xl font-bold tracking-tight text-navy">Nueva venta manual</h2>

        {error && (
          <div className="mb-4 rounded-xl border border-rojo/20 bg-rojo/10 px-3 py-2.5 text-sm text-rojo">
            {error}
          </div>
        )}
        {exito && (
          <div className="mb-4 rounded-xl border border-cian/25 bg-cian/10 px-3 py-2.5 text-sm text-navy">
            {exito}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="text-sm">
            <span className="field-label">
              Partner <span className="text-rojo">*</span>
            </span>
            {partner ? (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-peach/60 px-3 py-2">
                <span className="font-medium text-navy">
                  {partner.nombre_empresa}{' '}
                  <span className="text-xs text-gris-azul">({partner.id})</span>
                </span>
                <button type="button" onClick={() => setPartner(null)} className="btn-ghost">
                  Cambiar
                </button>
              </div>
            ) : (
              <>
                <input
                  type="text"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Buscar partner activo por nombre o código…"
                  aria-label="Buscar partner"
                  className="input"
                />
                <ul className="mt-1 max-h-40 overflow-y-auto rounded-xl border border-navy/10">
                  {resultados.length === 0 && (
                    <li className="px-3 py-2 text-gris-azul">No hay partners activos que coincidan.</li>
                  )}
                  {resultados.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => setPartner(p)}
                        className="w-full px-3 py-2 text-left hover:bg-peach/60"
                      >
                        {p.nombre_empresa} <span className="text-xs text-gris-azul">({p.id})</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>

          <div className="sm:w-1/2">
            <label className="block text-sm">
              <span className="field-label">
                Fecha de la venta <span className="text-rojo">*</span>
              </span>
              <input
                type="date"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                className="input"
              />
              <span className="mt-1 block text-xs text-gris-azul">
                Cuenta en el periodo {fecha ? fecha.slice(0, 7) : '—'}.
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <fieldset className="rounded-xl border border-naranja/40 p-4">
              <legend className="px-1">
                <Casilla
                  etiqueta="Electricidad"
                  marcada={venta.electricidad}
                  onChange={(v) => cambiar('electricidad', v)}
                  destacada
                />
              </legend>
              <div className={`space-y-3 ${venta.electricidad ? '' : 'opacity-40'}`}>
                <label className="block text-sm">
                  <span className="field-label">
                    CPE <span className="text-rojo">*</span>
                  </span>
                  <input
                    type="text"
                    value={venta.cpe}
                    disabled={!venta.electricidad}
                    onChange={(e) => cambiar('cpe', e.target.value)}
                    className="input"
                  />
                </label>
                <label className="block text-sm">
                  <span className="field-label">Potencia contratada (kVA)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={venta.potencia}
                    disabled={!venta.electricidad}
                    onChange={(e) => cambiar('potencia', e.target.value)}
                    className="input"
                  />
                </label>
                <Casilla
                  etiqueta="Débito directo (DD)"
                  marcada={venta.ddLuz}
                  disabled={!venta.electricidad}
                  onChange={(v) => cambiar('ddLuz', v)}
                />
                <Casilla
                  etiqueta="Factura electrónica (FE)"
                  marcada={venta.feLuz}
                  disabled={!venta.electricidad}
                  onChange={(v) => cambiar('feLuz', v)}
                />
              </div>
            </fieldset>

            <fieldset className="rounded-xl border border-azul/40 p-4">
              <legend className="px-1">
                <Casilla
                  etiqueta="Gas"
                  marcada={venta.gas}
                  onChange={(v) => cambiar('gas', v)}
                  destacada
                />
              </legend>
              <div className={`space-y-3 ${venta.gas ? '' : 'opacity-40'}`}>
                <label className="block text-sm">
                  <span className="field-label">
                    CUI <span className="text-rojo">*</span>
                  </span>
                  <input
                    type="text"
                    value={venta.cui}
                    disabled={!venta.gas}
                    onChange={(e) => cambiar('cui', e.target.value)}
                    className="input"
                  />
                </label>
                <Casilla
                  etiqueta="Débito directo (DD)"
                  marcada={venta.ddGas}
                  disabled={!venta.gas}
                  onChange={(v) => cambiar('ddGas', v)}
                />
                <Casilla
                  etiqueta="Factura electrónica (FE)"
                  marcada={venta.feGas}
                  disabled={!venta.gas}
                  onChange={(v) => cambiar('feGas', v)}
                />
              </div>
            </fieldset>
          </div>

          <Casilla etiqueta="Lleva SVA" marcada={venta.sva} onChange={(v) => cambiar('sva', v)} />

          <div className="flex justify-end gap-3">
            <button type="button" onClick={onCerrar} disabled={saving} className="btn-secondary">
              Cerrar
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Guardando…' : 'Guardar venta'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function Casilla({ etiqueta, marcada, onChange, disabled, destacada = false }) {
  return (
    <label className={`flex items-center gap-2 text-sm text-navy ${destacada ? 'font-bold' : ''}`}>
      <input
        type="checkbox"
        checked={marcada}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-naranja"
      />
      {etiqueta}
    </label>
  )
}
