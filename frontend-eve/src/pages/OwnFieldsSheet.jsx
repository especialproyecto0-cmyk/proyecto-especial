import { useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { titleCaseName } from '../utils/homeSummary.js'
import { cleanRequired, FIELD_INFO, GROUP_INFO, OWN_CHOICES, ownSummary, peopleText, REQUIRED_FIELD_KEYS } from '../utils/requiredFields.js'

// «Campos obligatorios…» a la medida de una persona o de varias (punto 92 de docs/contexto.md): cada
// campo «como todos» (lo de su columna en la tarjeta de Equipo), «pedirlo» o «no pedirlo». Pide el
// código de seguridad de la campaña (salvo que ya se escribió al abrir la tarjeta) y va de a 1.000.
// group: 'coordinator' (vale también para su ayudante), 'leader' o 'digitizer'.

const PART = 1000
const n = (value) => (value ?? 0).toLocaleString('es-CO')

function namesLine(names, count) {
  const shown = names.slice(0, 3).map(titleCaseName)
  if (shown.length === 0) return ''
  if (count <= shown.length) return shown.length === 1 ? `${shown[0]}.` : `${shown.slice(0, -1).join(', ')} y ${shown.at(-1)}.`
  return `${shown.join(', ')} y ${n(count - shown.length)} más.`
}

const TONES = {
  group: 'border-accent bg-accent/10 text-accent',
  require: 'border-ok bg-ok/10 text-ink',
  skip: 'border-warn bg-warn/10 text-ink',
}

export default function OwnFieldsSheet({ group, cedulas, names = [], groupList = [], current = null, code = '', onClose, onSaved }) {
  const [choices, setChoices] = useState(() => Object.fromEntries(REQUIRED_FIELD_KEYS.map((key) => [key, current?.[key] ?? 'group'])))
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const count = cedulas.length
  const required = cleanRequired(groupList)
  const own = Object.fromEntries(Object.entries(choices).filter(([, value]) => value !== 'group'))
  const who = peopleText(group, count)

  async function save(fields) {
    const specialCode = code || typed.trim()
    if (!specialCode) {
      setError('Escribe el código de seguridad de la campaña.')
      return
    }
    setBusy(true)
    setError('')
    const total = { updated: 0, cleared: 0, skipped: 0 }
    const parts = Math.ceil(count / PART)
    try {
      for (let i = 0; i < count; i += PART) {
        if (parts > 1) setProgress({ done: i, total: count })
        const { data } = await api.post('/digitizers/required-fields/people', {
          specialCode,
          group,
          cedulas: cedulas.slice(i, i + PART),
          fields,
          ...(parts > 1 ? { part: { n: i / PART + 1, of: parts } } : {}),
        })
        total.updated += data.updated
        total.cleared += data.cleared
        total.skipped += data.skipped ?? 0
      }
      onSaved?.({ ...total, own: fields, count })
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo guardar. Revisa la conexión e inténtalo otra vez.')
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  return (
    <Sheet title={`Campos obligatorios para ${who}`} subtitle={namesLine(names, count)} onClose={busy ? () => {} : onClose} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save(own)
        }}
        className="space-y-3"
      >
        <p className="text-[14px] text-ink">
          Escoge para cada campo. «Como todos» es lo de la columna de los {GROUP_INFO[group].who} (entre paréntesis, lo que dice hoy).
        </p>
        {REQUIRED_FIELD_KEYS.map((key) => (
          <fieldset key={key} className="rounded-card-sm border border-hairline px-3 pb-3 pt-1">
            <legend className="px-1 text-[14px] font-semibold text-ink">{FIELD_INFO[key].label}</legend>
            <div className="flex flex-wrap gap-2">
              {OWN_CHOICES.map(([value, label]) => {
                const on = choices[key] === value
                return (
                  <label
                    key={value}
                    className={`flex min-h-11 flex-[1_1_120px] cursor-pointer items-center justify-center gap-2 rounded-card-sm border px-3 text-[14px] ${
                      on ? `${TONES[value]} border-2 font-semibold` : 'border-hairline text-ink'
                    }`}
                  >
                    <input
                      type="radio"
                      name={`own-${key}`}
                      value={value}
                      checked={on}
                      onChange={() => setChoices((prev) => ({ ...prev, [key]: value }))}
                      className="accent-[var(--color-accent)]"
                    />
                    {value === 'group' ? `${label} (${required.includes(key) ? 'sí' : 'no'})` : label}
                  </label>
                )
              })}
            </div>
          </fieldset>
        ))}
        <p role="status" className="rounded-card-sm bg-field px-3 py-2.5 text-[14px] text-ink">
          {ownSummary(required, own, count)}
        </p>
        {!code && (
          <label className="block text-[14px] font-semibold text-ink">
            Código de seguridad de la campaña
            <input
              type="password"
              autoComplete="off"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className="mt-1 block h-11 w-full rounded-card-sm border border-hairline px-3 text-[16px] font-normal"
            />
          </label>
        )}
        {count > 1 && (
          <p className="text-[13px] text-ink">Si alguno ya tenía campos a su medida, queda con lo que escojas aquí.</p>
        )}
        <p className="text-[12px] text-ink-2">
          {count > PART ? 'Son muchos: se hace por partes y ves el avance. ' : ''}Queda en el Historial. No se le avisa a nadie: lo ven en
          los * de su formulario. Lo guardado antes no cambia.
        </p>
        {progress && (
          <p role="status" className="text-[14px] text-ink">
            Guardando… {n(progress.done)} de {n(progress.total)}
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-card-sm border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-bad">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button type="button" disabled={busy} onClick={() => save({})} className="min-h-11 px-2 text-[15px] font-semibold text-accent">
            Volver a lo de todos
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="h-11 rounded-card-sm border border-hairline px-4 text-[15px] text-ink"
            >
              Cancelar
            </button>
            <button type="submit" disabled={busy} className="h-11 rounded-card-sm bg-accent px-4 text-[15px] font-semibold text-white">
              {busy ? 'Guardando…' : count === 1 ? 'Guardar' : `Guardar para los ${n(count)}`}
            </button>
          </div>
        </div>
      </form>
    </Sheet>
  )
}
