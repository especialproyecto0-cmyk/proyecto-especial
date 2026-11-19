import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import MeetingGroupsPicker from './MeetingGroupsPicker.jsx'
import { EMPTY_GROUPS, fromLocalInput, groupsForServer, hasGroups, summaryLine, toLocalInput } from '../utils/notebook.js'
import { useNotebookAux } from '../hooks/notebookAux.js'

// La próxima hora en punto (para no tener que escribirla)
function nextHour(now = new Date()) {
  const d = new Date(now)
  d.setMinutes(0, 0, 0)
  d.setHours(d.getHours() + 1)
  return toLocalInput(d)
}

// Nueva reunión de «Mi libreta»: nombre, lugar, día y hora, y «¿A quién
// esperas?» juntando grupos (ver MeetingGroupsPicker: líderes de uno o varios
// coordinadores, con ellos o sin ellos; coordinadores; personas sueltas; la
// lista de otra reunión). Después, al pasar lista, «+ Agregar» suma más.
export default function MeetingForm({ onCancel, onCreated }) {
  const aux = useNotebookAux()
  const [form, setForm] = useState({ name: '', place: '', when: nextHour() })
  const [groups, setGroups] = useState(EMPTY_GROUPS)
  const [summary, setSummary] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Cuántos quedan en la lista (el servidor quita los repetidos)
  useEffect(() => {
    if (!hasGroups(groups)) return
    let cancelled = false
    const timer = setTimeout(() => {
      api
        .post('/notebook/meetings/preview', { groups: groupsForServer(groups) })
        .then((res) => !cancelled && setSummary({ ...res.data, error: '' }))
        .catch((err) => !cancelled && setSummary({ total: null, error: err.response?.data?.message || 'No se pudo contar la lista.' }))
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [groups])

  const shown = hasGroups(groups) ? summary : { total: 0, coordinators: 0, leaders: 0, affiliates: 0, others: 0 }

  async function create(e) {
    e.preventDefault()
    if (!form.name.trim()) return setError('Escribe el nombre de la reunión.')
    const startsAt = fromLocalInput(form.when)
    if (!startsAt) return setError('Escoge el día y la hora de la reunión.')
    setBusy(true)
    setError('')
    try {
      const res = await api.post('/notebook/meetings', { name: form.name, place: form.place, startsAt, groups: groupsForServer(groups) })
      onCreated(res.data)
    } catch (err) {
      setBusy(false)
      setError(
        navigator.onLine === false
          ? 'Sin señal: para crear la reunión hace falta conexión.'
          : err.response?.data?.message || 'No se pudo crear la reunión.',
      )
    }
  }

  const field = 'w-full h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[16px] text-ink'

  return (
    <form onSubmit={create} className="max-w-2xl mx-auto min-w-0 space-y-4 pb-40 sm:pb-6 [overflow-wrap:anywhere]">
      <button
        type="button"
        onClick={onCancel}
        className="min-h-11 -ml-1 px-1 inline-flex items-center gap-1 text-[15px] font-medium text-accent"
      >
        <span aria-hidden="true">‹</span> {aux ? 'Libreta' : 'Mi libreta'}
      </button>
      <h2 className="font-display text-[26px] sm:text-[30px] leading-tight font-bold tracking-title text-ink">Nueva reunión</h2>

      <section className="bg-surface rounded-card shadow-card-sm p-4 space-y-3">
        <label className="block">
          <span className="block text-[14px] font-medium text-ink mb-1.5">Nombre de la reunión</span>
          <input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            maxLength={120}
            placeholder="Ej.: Reunión con líderes del sur"
            className={field}
          />
        </label>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block">
            <span className="block text-[14px] font-medium text-ink mb-1.5">Lugar</span>
            <input
              value={form.place}
              onChange={(e) => setForm({ ...form, place: e.target.value })}
              maxLength={120}
              placeholder="Ej.: Sonalis"
              className={field}
            />
          </label>
          <label className="block">
            <span className="block text-[14px] font-medium text-ink mb-1.5">Día y hora</span>
            <input type="datetime-local" value={form.when} onChange={(e) => setForm({ ...form, when: e.target.value })} className={field} />
          </label>
        </div>
      </section>

      <section aria-labelledby="quien" className="space-y-2">
        <div className="flex items-baseline gap-2">
          <h3 id="quien" className="text-[16px] font-semibold text-ink">
            ¿A quién esperas?
          </h3>
          <span className="ml-auto text-[12px] text-ink-2">Junta los grupos que quieras</span>
        </div>
        <MeetingGroupsPicker groups={groups} onChange={setGroups} />
        <p className="text-[12px] text-ink-2">
          Sin grupos, la lista empieza vacía. Al pasar lista puedes agregar más con «+ Agregar».
        </p>
      </section>

      <div className="fixed sm:static bottom-0 inset-x-0 z-20 bg-surface border-t border-hairline sm:border sm:rounded-card px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-4 space-y-2">
        <p role="status" className="text-[14px] text-ink">
          {shown?.total === null || shown === null ? (
            <span className="text-ink-2">{shown?.error || 'Contando…'}</span>
          ) : (
            <>
              <strong className="font-bold">En la lista: {shown.total.toLocaleString('es-CO')}</strong>
              {shown.total > 0 && <span className="text-ink-2"> · {summaryLine(shown)}</span>}
              {shown.total > 0 && (
                <span className="block text-[12px] text-ink-2">Si alguien queda en dos grupos, cuenta una sola vez.</span>
              )}
            </>
          )}
        </p>
        {error && (
          <p role="alert" className="text-[14px] text-bad">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || shown?.total === null}
          className="w-full h-12 rounded-full bg-accent text-white text-[16px] font-semibold hover:bg-accent-hover disabled:opacity-60"
        >
          {busy ? 'Creando…' : 'Crear y pasar lista'}
        </button>
      </div>
    </form>
  )
}
