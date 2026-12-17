import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'

const campos = [
  { key: 'base_escalon_1', label: 'Base escalón 1 (€/contrato)', hint: 'Hasta el umbral 1' },
  { key: 'base_escalon_2', label: 'Base escalón 2 (€/contrato)', hint: 'Entre umbral 1 y umbral 2' },
  { key: 'base_escalon_3', label: 'Base escalón 3 (€/contrato)', hint: 'Por encima del umbral 2' },
  { key: 'umbral_escalon_1', label: 'Umbral escalón 1 (nº contratos)' },
  { key: 'umbral_escalon_2', label: 'Umbral escalón 2 (nº contratos)' },
  { key: 'bonus_dd', label: 'Bonus débito directo (€/contrato)' },
  { key: 'bonus_fe', label: 'Bonus factura electrónica (€/contrato)' },
  { key: 'sva_tarifa_baja', label: 'Tarifa SVA baja (€/contrato)' },
  { key: 'sva_tarifa_alta', label: 'Tarifa SVA alta (€/contrato)' },
  { key: 'sva_umbral_pct', label: 'Umbral % SVA para tarifa alta' },
  {
    key: 'potencia_umbral_kva',
    label: 'Umbral potencia contratada (kVA)',
    hint: 'Solo electricidad. Por encima de este valor aplica la base de alta potencia.',
  },
  {
    key: 'base_alta_potencia',
    label: 'Base de alta potencia (€/contrato)',
    hint: 'Sustituye a la base por escalón para esos contratos, sea cual sea el escalón del mes.',
  },
  {
    key: 'dias_regularizacion',
    label: 'Días mínimos de contrato (regularización)',
    hint: 'Una baja antes de estos días desde el alta se descuenta en la siguiente factura.',
  },
  {
    key: 'dias_minimos_pago',
    label: 'Días activos antes de pagar un contrato',
    hint: 'Un contrato entra en el pago del día 20 cuando lleva más de estos días.',
  },
]

export default function Configuracion() {
  const [config, setConfig] = useState(null)
  const [form, setForm] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    fetchConfig()
  }, [])

  async function fetchConfig() {
    setLoading(true)
    setError('')
    const { data, error: err } = await supabase
      .from('configuracion_comisiones')
      .select('*')
      .eq('vigente', true)
      .maybeSingle()

    if (err) {
      setError('Error al cargar la configuración: ' + err.message)
    } else {
      setConfig(data)
      setForm(data)
    }
    setLoading(false)
  }

  function handleChange(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    setSuccess('')

    const { error: err } = await supabase.rpc('versionar_configuracion_comisiones', {
      p_base_escalon_1: Number(form.base_escalon_1),
      p_base_escalon_2: Number(form.base_escalon_2),
      p_base_escalon_3: Number(form.base_escalon_3),
      p_umbral_escalon_1: Number(form.umbral_escalon_1),
      p_umbral_escalon_2: Number(form.umbral_escalon_2),
      p_bonus_dd: Number(form.bonus_dd),
      p_bonus_fe: Number(form.bonus_fe),
      p_sva_tarifa_baja: Number(form.sva_tarifa_baja),
      p_sva_tarifa_alta: Number(form.sva_tarifa_alta),
      p_sva_umbral_pct: Number(form.sva_umbral_pct),
      p_potencia_umbral_kva: Number(form.potencia_umbral_kva),
      p_base_alta_potencia: Number(form.base_alta_potencia),
      p_dias_regularizacion: Number(form.dias_regularizacion ?? 90),
      p_dias_minimos_pago: Number(form.dias_minimos_pago ?? 30),
    })

    setSaving(false)

    if (err) {
      setError('Error al guardar: ' + err.message)
      return
    }

    setSuccess('Configuración guardada. Solo afecta a los cálculos de comisiones futuros.')
    fetchConfig()
  }

  if (loading) {
    return <p className="text-gris-azul">Cargando configuración…</p>
  }

  if (!form) {
    return (
      <div className="rounded-xl border border-rojo/20 bg-rojo/10 px-3 py-2.5 text-sm text-rojo">
        No se ha encontrado ninguna configuración vigente. Revisa que el esquema SQL se haya ejecutado
        correctamente.
      </div>
    )
  }

  return (
    <div className="max-w-3xl">
      <h2 className="mb-2 text-2xl font-bold tracking-tight text-navy">
        Configuración de parámetros de comisión
      </h2>
      <p className="mb-6 text-sm text-gris-azul">
        Vigente desde <strong>{config.vigente_desde}</strong>. Al guardar se crea una nueva versión
        vigente; los cálculos de comisiones ya realizados conservan su propio snapshot y no se ven
        afectados.
      </p>
      <p className="mb-6 text-sm text-navy">
        Estos parámetros se aplican igual a <strong>electricidad y gas</strong>, y cada uno calcula su
        escalón con sus propios contratos. La base de alta potencia solo afecta a electricidad.
      </p>

      {error && (
        <div className="mb-4 rounded-xl border border-rojo/20 bg-rojo/10 px-3 py-2.5 text-sm text-rojo">
          {error}
        </div>
      )}
      {success && (
        <div className="mb-4 rounded-xl border border-cian/25 bg-cian/10 px-3 py-2.5 text-sm text-navy">
          {success}
        </div>
      )}

      <form onSubmit={handleSubmit} className="card grid grid-cols-1 gap-4 sm:grid-cols-2">
        {campos.map((campo) => (
          <label key={campo.key} className="block text-sm">
            <span className="field-label">{campo.label}</span>
            <input
              type="number"
              step="0.01"
              value={form[campo.key] ?? ''}
              onChange={(e) => handleChange(campo.key, e.target.value)}
              className="input"
            />
            {campo.hint && <span className="mt-1 block text-xs text-gris-azul">{campo.hint}</span>}
          </label>
        ))}

        <div className="col-span-full mt-2 flex justify-end">
          <button type="submit" disabled={saving} className="btn-primary">
            {saving ? 'Guardando…' : 'Guardar nueva versión'}
          </button>
        </div>
      </form>
    </div>
  )
}
