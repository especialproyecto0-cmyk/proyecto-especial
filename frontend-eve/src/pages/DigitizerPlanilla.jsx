import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../api/axios.js'
import { PersonFields, PersonProblem } from './PersonFormFields.jsx'
import { SearchBox } from './assignmentsUi.jsx'
import Sheet from './Sheet.jsx'
import { cleanPayload, personProblem } from '../utils/personForm.js'
import { checkNotice, correctionPayload, matchesPerson, whenText } from '../utils/digitizers.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Qué se digita en cada planilla del Digitador (ver DigitizerDashboard.jsx):
// afiliados de un líder, líderes de un coordinador o coordinadores de un grupo.
// Mismos campos (y los mismos que se omiten) que Cargas › Manual.
const PLANILLAS = {
  affiliates: {
    check: 'affiliate',
    parentKey: 'leaderCedula',
    post: '/digitizer/affiliates',
    entries: (parent) => `/digitizer/leaders/${encodeURIComponent(parent)}/entries`,
    omit: ['phone2', 'email', 'sex', 'birthDate'],
    one: 'afiliado',
    many: 'afiliados',
  },
  leaders: {
    check: 'leader',
    parentKey: 'coordinatorCedula',
    post: '/digitizer/leaders',
    entries: (parent) => `/digitizer/coordinators/${encodeURIComponent(parent)}/entries`,
    omit: [],
    one: 'líder',
    many: 'líderes',
  },
  coordinators: {
    check: 'coordinator',
    parentKey: 'groupCode',
    post: '/digitizer/coordinators',
    entries: () => '/digitizer/coordinator-entries',
    omit: [],
    one: 'coordinador',
    many: 'coordinadores',
  },
}

const EMPTY = {
  cedula: '',
  firstName: '',
  lastName: '',
  phone: '',
  phone2: '',
  email: '',
  address: '',
  neighborhood: '',
  municipality: '',
  birthDate: '',
  sex: '',
}
const BLOCKING = ['same', 'other', 'invalid']
const ENTRIES_STEP = 30

const TONES = {
  warn: 'bg-warn/10 text-ink border-warn/40',
  bad: 'bg-bad/10 text-ink border-bad/40',
}

// Una planilla: el formulario arriba (o a la izquierda en el computador) y lo
// que ya hay en ella. Guardar deja todo listo para la siguiente cédula.
// kind: affiliates | leaders | coordinators; parent: la cédula del líder o del
// coordinador (o el código del grupo); onSaved: para refrescar las cifras.
function DigitizerPlanilla({ kind, parent, header, onSaved }) {
  const config = PLANILLAS[kind]
  const [entries, setEntries] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [correcting, setCorrecting] = useState(null)

  const loadEntries = useCallback(() => {
    if (!parent && kind !== 'coordinators') return
    api
      .get(config.entries(parent))
      .then((res) => {
        setEntries(res.data)
        setLoadError('')
      })
      .catch((err) => setLoadError(err.response?.data?.message || 'No se pudo cargar la planilla'))
  }, [config, parent, kind])

  useEffect(() => {
    loadEntries()
  }, [loadEntries])

  function saved() {
    loadEntries()
    onSaved?.()
  }

  function correctByCedula(cedula) {
    const entry = entries?.find((e) => e.mine && e.cedula === cedula)
    if (entry) setCorrecting(entry)
  }

  return (
    <div className="space-y-3">
      {header}
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <EntryForm config={config} parent={parent} onSaved={saved} onCorrect={correctByCedula} />
        <Entries config={config} entries={entries} error={loadError} onCorrect={setCorrecting} />
      </div>
      {correcting && (
        <CorrectSheet
          entry={correcting}
          config={config}
          onClose={() => setCorrecting(null)}
          onSaved={() => {
            setCorrecting(null)
            loadEntries()
          }}
        />
      )}
    </div>
  )
}

function EntryForm({ config, parent, onSaved, onCorrect }) {
  const [data, setData] = useState(EMPTY)
  const [check, setCheck] = useState(null)
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(null)
  const [error, setError] = useState('')
  const cedulaRef = useRef(null)
  const currentCedula = useRef('')

  // Al abrir la planilla, listo para escribir la primera cédula
  useEffect(() => {
    cedulaRef.current?.focus({ preventScroll: true })
  }, [parent])

  function update(key, value) {
    setData((prev) => ({ ...prev, [key]: value }))
    if (key === 'cedula') {
      currentCedula.current = value.trim()
      setCheck(null)
    }
    if (key !== 'addressProblem') setError('')
  }

  // Apenas se sale de la cédula: ¿ya está aquí? ¿es de otro? (si es nueva, nada)
  async function checkCedula() {
    const cedula = data.cedula.trim()
    if (!cedula || check?.cedula === cedula) return
    try {
      const res = await api.get('/digitizer/check', { params: { kind: config.check, cedula, parent: parent || '' } })
      if (currentCedula.current === cedula) setCheck({ cedula, result: res.data })
    } catch {
      // sin aviso: al guardar, el servidor igual no deja repetir
    }
  }

  const notice = checkNotice(check?.result, config.check)
  const blocked = BLOCKING.includes(check?.result?.status)
  const canSubmit =
    data.cedula.trim() && data.firstName.trim() && data.lastName.trim() && parent && !personProblem(data) && !blocked && !saving

  async function submit(e) {
    e.preventDefault()
    if (!canSubmit) return
    setSaving(true)
    setError('')
    try {
      const res = await api.post(config.post, { ...cleanPayload(data), [config.parentKey]: parent })
      setDone({ name: `${data.firstName} ${data.lastName}`.trim().toUpperCase(), message: res.data?.message || null })
      setData(EMPTY)
      setCheck(null)
      currentCedula.current = ''
      cedulaRef.current?.focus()
      onSaved()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo guardar. Revisa la conexión e inténtalo otra vez.')
    } finally {
      setSaving(false)
    }
  }

  // Enter en la cédula pasa a Nombres (y la revisa); en lo demás, guarda
  function onKeyDown(e) {
    if (e.key !== 'Enter' || e.target.tagName === 'TEXTAREA') return
    if (e.target === cedulaRef.current) {
      e.preventDefault()
      const fields = [...e.currentTarget.querySelectorAll('input:not([type=hidden]), select')]
      fields[fields.indexOf(e.target) + 1]?.focus()
    }
  }

  const noticeBox = notice && (
    <div role="status" className={`-mt-1 mb-3 rounded-card-sm border px-3 py-2 text-[13px] ${TONES[notice.tone]}`}>
      <p className="font-semibold">{notice.title}</p>
      {notice.text && <p className="text-ink-2 mt-0.5">{notice.text}</p>}
      {notice.mine && (
        <button type="button" onClick={() => onCorrect(check.cedula)} className="mt-1 text-accent font-medium">
          Corregir
        </button>
      )}
    </div>
  )

  return (
    <form
      onSubmit={submit}
      onKeyDown={onKeyDown}
      className="rounded-card bg-surface shadow-card-sm p-4 [&_input]:scroll-mt-20 [&_select]:scroll-mt-20"
      noValidate
    >
      {done && (
        <div role="status" className="mb-3 rounded-card-sm bg-ok/10 border border-ok/40 px-3 py-2 text-[13px] text-ink">
          <p>
            ✓ Guardado: <b>{done.name}</b>
          </p>
          {done.message && <p className="text-ink-2 mt-0.5">{done.message}</p>}
        </div>
      )}
      <PersonFields
        data={data}
        onChange={update}
        omit={config.omit}
        cedula={{ inputRef: cedulaRef, onBlur: checkCedula, notice: noticeBox }}
      />
      <PersonProblem data={data} />
      {error && <p className="text-[13px] text-bad mb-2">{error}</p>}
      <button
        type="submit"
        disabled={!canSubmit}
        className="w-full h-11 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover disabled:opacity-40 transition"
      >
        {saving ? 'Guardando…' : 'Guardar y seguir'}
      </button>
    </form>
  )
}

// Lo que ya hay en la planilla: lo suyo con «Corregir»; lo de otros, solo el nombre
function Entries({ config, entries, error, onCorrect }) {
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(ENTRIES_STEP)
  if (error) return <p className="rounded-card bg-surface shadow-card-sm p-4 text-[13px] text-bad">{error}</p>
  if (!entries) return <p className="rounded-card bg-surface shadow-card-sm p-4 text-[13px] text-ink-2">Cargando…</p>

  const filtered = entries.filter((e) => matchesPerson(e, query))
  const mine = entries.filter((e) => e.mine).length
  return (
    <section className="rounded-card bg-surface shadow-card-sm p-4">
      <p className="text-[12px] font-semibold uppercase tracking-wide text-ink-2">
        En esta planilla · {entries.length.toLocaleString('es-CO')}
        {mine > 0 && mine < entries.length && <span className="normal-case font-normal"> (tuyos {mine})</span>}
      </p>
      {entries.length > 8 && (
        <div className="mt-2">
          <SearchBox value={query} onChange={setQuery} placeholder="Buscar en la planilla…" />
        </div>
      )}
      {entries.length === 0 && (
        <p className="text-[13px] text-ink-2 mt-2">Todavía no hay {config.many}. El primero que guardes aparece aquí.</p>
      )}
      <ul className="mt-1 divide-y divide-hairline">
        {filtered.slice(0, shown).map((e, i) => (
          <li key={e.cedula ?? `o-${i}`} className="py-2.5 flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-[14px] font-medium text-ink truncate">{e.name || '—'}</p>
              <p className="text-[12px] text-ink-2 truncate">
                {e.mine ? `tú · ${whenText(e.registeredAt)}` : e.by ? `por ${titleCaseName(e.by)}` : 'ya estaba'}
                {e.groupName ? ` · ${e.groupName}` : ''}
              </p>
            </div>
            {e.mine && (
              <button
                type="button"
                onClick={() => onCorrect(e)}
                className="shrink-0 h-9 px-3 rounded-full text-[13px] font-medium text-accent hover:bg-field"
              >
                Corregir
              </button>
            )}
          </li>
        ))}
      </ul>
      {filtered.length > shown && (
        <button
          type="button"
          onClick={() => setShown((n) => n + ENTRIES_STEP)}
          className="mt-1 w-full h-10 text-[13px] font-medium text-accent"
        >
          Ver más ({(filtered.length - shown).toLocaleString('es-CO')})
        </button>
      )}
    </section>
  )
}

// Corregir algo que digitó él mismo (la cédula no se cambia)
function CorrectSheet({ entry, config, onClose, onSaved }) {
  const [data, setData] = useState(() => {
    const start = {}
    for (const key of Object.keys(EMPTY)) start[key] = entry[key] ?? ''
    return start
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function update(key, value) {
    setData((prev) => ({ ...prev, [key]: value }))
  }

  const canSave = data.firstName.trim() && data.lastName.trim() && !personProblem(data) && !saving

  async function save(e) {
    e.preventDefault()
    if (!canSave) return
    setSaving(true)
    setError('')
    try {
      await api.patch(`/digitizer/people/${encodeURIComponent(entry.cedula)}`, correctionPayload(data, config.omit))
      onSaved()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo guardar la corrección')
      setSaving(false)
    }
  }

  return (
    <Sheet title="Corregir" subtitle={entry.name} onClose={onClose}>
      <form onSubmit={save} noValidate>
        <PersonFields data={data} onChange={update} omit={config.omit} cedula={{ readOnly: true }} />
        <PersonProblem data={data} />
        {error && <p className="text-[13px] text-bad mb-2">{error}</p>}
        <button
          type="submit"
          disabled={!canSave}
          className="w-full h-11 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover disabled:opacity-40 transition"
        >
          {saving ? 'Guardando…' : 'Guardar corrección'}
        </button>
      </form>
    </Sheet>
  )
}

export default DigitizerPlanilla
