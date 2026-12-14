import { useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { PersonFields, PersonProblem } from './PersonFormFields.jsx'
import { personProblem } from '../utils/personForm.js'
import { correctionPayload, whenText } from '../utils/digitizers.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { isUnreachable } from '../utils/offlineQueue.js'
import { DEFAULT_ALERTS, typingWarnings } from '../utils/coordinatorAlerts.js'
import { matchesWho, typedByText, whoChips } from '../utils/coordinatorTeam.js'
import { FilterChips } from './ListControls.jsx'
import { useWords } from '../utils/words.js'

// «Corregir ahora» (el coordinador): lo que le devolvió el verificador, uno
// por uno y con todo ya lleno. Arriba, qué hay que revisar; cambia solo eso y
// «Guardar y siguiente» (vuelve al verificador marcado «Corregido»). La
// cédula no se cambia. Solo con el plazo abierto y con señal. Ver backend
// coordinator-digit.service.ts › correct y myReturned.
// leaderCedula: solo los de ese líder. renderPhoto(draft, onDone): la ventana
// de la foto (la de CoordinatorHome), para cuando lo que falta es la foto.
// El coordinador con ayudantes corrige también lo de ellos: cada uno dice quién lo
// digitó, y «Tuyos · De María» deja corregir lo de uno solo (initialWho: desde
// «Tus ayudantes», el usuario de ese ayudante).

const OMIT = ['phone2', 'email', 'sex', 'birthDate']
const FIELDS = ['firstName', 'lastName', 'phone', 'address', 'neighborhood', 'municipality']
const n = (value) => (value ?? 0).toLocaleString('es-CO')
const dataOf = (d) => Object.fromEntries(FIELDS.map((k) => [k, d[k] ?? '']))

function ReturnedFlow({ leaderCedula = null, initialWho = 'all', leaders = [], me, onClose, onDone, renderPhoto }) {
  const w = useWords()
  const [items, setItems] = useState(null)
  const [who, setWho] = useState(initialWho)
  // Los ya corregidos (no vuelven a salir al cambiar de «Quién»)
  const [fixedIds, setFixedIds] = useState(() => new Set())
  const [hidden, setHidden] = useState(() => new Set())
  const [index, setIndex] = useState(0)
  const [data, setData] = useState(null)
  const [fixed, setFixed] = useState(0)
  const [others, setOthers] = useState({}) // lo enviado a cada líder, para el aviso mientras corrige
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [photoFor, setPhotoFor] = useState(null)

  useEffect(() => {
    api
      .get('/coordinator-digit/returned')
      .then((res) => {
        const list = leaderCedula ? res.data.filter((d) => d.leaderCedula === leaderCedula) : res.data
        setItems(list)
        const first = list.find((d) => matchesWho(d, initialWho)) ?? list[0]
        if (!list.some((d) => matchesWho(d, initialWho))) setWho('all')
        if (first) setData(dataOf(first))
      })
      .catch((err) => setError(isUnreachable(err) ? 'Sin señal: para corregir necesitas internet.' : err.response?.data?.message || 'No se pudo cargar'))
  }, [leaderCedula, initialWho])

  const queue = useMemo(() => (items ?? []).filter((d) => matchesWho(d, who) && !hidden.has(d.id)), [items, who, hidden])
  const left = (items ?? []).filter((d) => !fixedIds.has(d.id))
  const whoOptions = whoChips(left, { mine: 'Tuyos' }).map((c) => (c.id === 'me' || c.id === 'all' ? c : { ...c, label: `De ${c.label}` }))
  function pickWho(id) {
    const first = (items ?? []).find((d) => matchesWho(d, id) && !fixedIds.has(d.id))
    setWho(id)
    setHidden(new Set(fixedIds))
    setIndex(0)
    setError('')
    setData(first ? dataOf(first) : null)
  }

  const item = queue[index] ?? null
  const leaderOfItem = item?.leaderCedula
  useEffect(() => {
    if (!leaderOfItem || others[leaderOfItem]) return
    api
      .get(`/coordinator-digit/leaders/${encodeURIComponent(leaderOfItem)}/drafts`)
      .then((res) => setOthers((prev) => ({ ...prev, [leaderOfItem]: res.data.filter((d) => d.state !== 'not-in') })))
      .catch(() => {})
  }, [leaderOfItem, others])

  function go(next) {
    setIndex(next)
    setError('')
    if (queue[next]) setData(dataOf(queue[next]))
  }

  async function save() {
    if (!item || saving) return
    setSaving(true)
    setError('')
    try {
      await api.patch(`/coordinator-digit/drafts/${item.id}`, correctionPayload({ ...data, cedula: item.cedula }, OMIT))
      setFixed((k) => k + 1)
      setFixedIds((ids) => new Set(ids).add(item.id))
      go(index + 1)
    } catch (err) {
      setError(isUnreachable(err) ? 'Sin señal: para corregir necesitas internet. Inténtalo cuando vuelva.' : err.response?.data?.message || 'No se pudo guardar')
    } finally {
      setSaving(false)
    }
  }

  const leader = leaders.find((l) => l.cedula === item?.leaderCedula)
  const warnings = item && data ? typingWarnings(data, { others: others[item.leaderCedula] ?? [], leader, me, settings: me?.alerts ?? DEFAULT_ALERTS, skipId: item.id }) : []
  const canSave = data && data.firstName.trim() && data.lastName.trim() && !personProblem(data) && !saving
  const done = items !== null && index >= queue.length

  return (
    <Sheet
      title="Corregir lo devuelto"
      subtitle={items && !done && item ? `Vas en ${n(index + 1)} de ${n(queue.length)} · ${w.leader.one} ${titleCaseName(item.leaderName)}` : undefined}
      onClose={() => (fixed > 0 ? onDone(fixed) : onClose())}
      wide
    >
      {items === null && !error && <p className="text-[14px] text-ink-2">Cargando…</p>}
      {items !== null && items.length === 0 && <p className="text-[14px] text-ink-2">No tienes nada por corregir.</p>}
      {whoOptions.length > 0 && !done && (
        <div className="mb-3 flex items-center gap-2">
          <span className="shrink-0 text-[13px] font-semibold text-ink-2">Quién:</span>
          <FilterChips
            options={whoOptions.map((c) => ({ id: c.id, label: c.label, count: n(c.count) }))}
            active={who}
            onSelect={pickWho}
            className="min-w-0"
          />
        </div>
      )}
      {done && items.length > 0 && (
        <div className="text-center py-2">
          <p className="text-[17px] font-semibold text-ink">
            {fixed === 0 ? 'No corregiste ninguno' : `✓ Corregiste ${fixed === 1 ? '1' : n(fixed)}`}
          </p>
          <p className="text-[14px] text-ink-2 mt-1">
            {fixed > 0 ? 'Le llegan otra vez al verificador, marcados «Corregido».' : 'Los que saltaste siguen por corregir.'}
          </p>
          <button
            type="button"
            onClick={() => (fixed > 0 ? onDone(fixed) : onClose())}
            className="mt-4 w-full h-11 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover"
          >
            Listo
          </button>
        </div>
      )}
      {item && data && !done && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (canSave) save()
          }}
          noValidate
        >
          {item.typedBy && (
            <p className="mb-2 rounded-card-sm bg-blue-50 border border-blue-200 px-3 py-2.5 text-[14px] text-blue-900">
              <b>{typedByText(item.typedBy)}</b>
              {item.typedBy.gone ? '' : ', tu ayudante'} ({whenText(item.registeredAt)}). Lo puedes corregir tú.
            </p>
          )}
          <div role="note" className="mb-3 rounded-card-sm border border-amber-300 bg-amber-50 px-3 py-2.5 text-[14px] text-amber-900">
            <p className="font-semibold">↩ {item.reason}</p>
            <p className="text-[12.5px] mt-0.5">Cambia solo eso. Lo demás ya quedó guardado.</p>
          </div>
          <p className="text-[13px] text-ink-2 mb-2">
            CC <b className="text-ink">{item.cedula}</b>
          </p>
          <PersonFields data={data} onChange={(k, v) => setData((p) => ({ ...p, [k]: v }))} omit={OMIT} cedula={{ readOnly: true, hidden: true }} />
          <PersonProblem data={data} />
          {warnings.length > 0 && (
            <div role="status" className="mb-3 rounded-card-sm border border-amber-300 bg-amber-50 px-3 py-2.5 text-[13.5px] text-amber-900 space-y-1">
              {warnings.map((w) => (
                <p key={w.field}>⚠ {w.text}</p>
              ))}
            </div>
          )}
          {item.returnFields.includes('photo') && renderPhoto && (
            <button
              type="button"
              onClick={() => setPhotoFor(item)}
              className="mb-3 w-full h-11 rounded-full border border-accent/40 text-accent text-[15px] font-medium hover:bg-field"
            >
              📷 {item.photo ? 'Cambiar la foto' : 'Agregar la foto'}
            </button>
          )}
          {error && <p className="text-[13px] text-bad mb-2">{error}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => go(index + 1)}
              disabled={saving}
              className="h-11 px-5 rounded-full border border-hairline text-[15px] font-medium text-ink-2 disabled:opacity-50"
            >
              Saltar
            </button>
            <button
              type="submit"
              disabled={!canSave}
              className="flex-1 h-11 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover disabled:opacity-40"
            >
              {saving ? 'Guardando…' : index + 1 < items.length ? 'Guardar y siguiente' : 'Guardar'}
            </button>
          </div>
        </form>
      )}
      {error && items === null && <p className="text-[14px] text-bad">{error}</p>}
      {photoFor &&
        renderPhoto(photoFor, () => {
          setPhotoFor(null)
          setItems((list) => list.map((d) => (d.id === photoFor.id ? { ...d, photo: d.photo ?? 'nueva' } : d)))
        })}
    </Sheet>
  )
}

export default ReturnedFlow
