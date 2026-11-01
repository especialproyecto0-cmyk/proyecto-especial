import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import { PersonFields, PersonProblem } from './PersonFormFields.jsx'
import { Segmented } from './assignmentsUi.jsx'
import ReturnForm from './ReturnForm.jsx'
import { cleanPayload, personProblem } from '../utils/personForm.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { whenText } from '../utils/digitizers.js'
import { DECISIONS, REJECT_OPTIONS } from '../utils/coordinatorDigit.js'
import {
  ALERT_SHORT,
  ALERT_TONES,
  CAMPAIGN_RETURN_OPTIONS,
  filterCampaignRows,
  groupProgress,
  groupTitle,
  keepSkipped,
  nextCedula,
  progressLine,
} from '../utils/campaignVerify.js'

// Verificar una campaña entera antes de integrarla (la asigna el Super Admin;
// ver backend campaign-verify/verify-rules.ts). Igual que lo de un
// coordinador: «Uno por uno» y «Tabla», de arriba hacia abajo (cada
// coordinador y sus líderes, después los afiliados de cada líder). Copia la
// cédula, confirma que corresponda al nombre, corrige lo demás (la cédula no)
// y decide: ✓ · ⚠ · ✗ · ↩ devolver a la campaña de origen («Por corregir»).
// Lo que corrige queda en la campaña de origen, con su nombre.

const OMIT = ['phone2', 'email', 'sex', 'birthDate']
const FIELDS = ['firstName', 'lastName', 'phone', 'address', 'neighborhood', 'municipality']
const STEP = 50
const n = (value) => (value ?? 0).toLocaleString('es-CO')
const VIEW_KEY = 'eve:verificar-campana:vista'

function readView() {
  try {
    return sessionStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'one'
  } catch {
    return 'one'
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

function CampaignVerify({ source, onChanged }) {
  const base = `/campaign-verify/${source.sourceId}`
  const [coordinator, setCoordinator] = useState('')
  const [pending, setPending] = useState(null) // { rows, groups, truncated }
  const [view, setView] = useState(readView)
  const [openCedula, setOpenCedula] = useState(null)
  const [fromTable, setFromTable] = useState(false)
  const [record, setRecord] = useState(undefined) // undefined: cargando · null: no hay más
  const [error, setError] = useState('')
  const [last, setLast] = useState(null) // { cedula, name, decision } — para «Deshacer»
  const [skipped, setSkipped] = useState(() => new Set())
  const [notice, setNotice] = useState('')

  const loadPending = useCallback(() => {
    return api
      .get(`${base}/pending`, { params: { coordinator: coordinator || undefined } })
      .then((res) => {
        setPending(res.data)
        setError('')
      })
      .catch((err) => setError(err.response?.data?.message || 'No se pudo cargar lo que falta. Revisa la conexión e inténtalo otra vez.'))
  }, [base, coordinator])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- al cambiar de coordinador: «Cargando…» y lo suyo
    setPending(null)
    setOpenCedula(null)
    loadPending()
  }, [loadPending])

  const rows = pending?.rows ?? []
  const pendingSkipped = pending ? keepSkipped(skipped, rows) : skipped
  const currentCedula = openCedula ?? (pending ? nextCedula(rows, pendingSkipped) : null)
  const ready = pending !== null

  useEffect(() => {
    if (!ready) return undefined
    if (currentCedula === null) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no queda nada (o solo saltados)
      setRecord(null)
      return undefined
    }
    let alive = true
    setRecord(undefined)
    api
      .get(`${base}/records/${encodeURIComponent(currentCedula)}`)
      .then((res) => {
        if (!alive) return
        if (res.data.record) return setRecord(res.data.record)
        setPending((p) => p && { ...p, rows: p.rows.filter((r) => r.cedula !== currentCedula) })
        setOpenCedula(null)
      })
      .catch((err) => {
        if (!alive) return
        setRecord(null)
        setError(err.response?.data?.message || 'No se pudo cargar la persona. Revisa la conexión e inténtalo otra vez.')
      })
    return () => {
      alive = false
    }
  }, [base, currentCedula, ready])

  // Sin nada en pantalla, o mirando la tabla: cada 30 s mira si llegó algo (lo corregido vuelve)
  useVisibleInterval(() => {
    if (ready && (rows.length === 0 || view === 'table')) loadPending()
  }, 30_000)

  function changeView(next) {
    setView(next)
    setFromTable(false)
    setOpenCedula(null)
    loadPending()
    try {
      sessionStorage.setItem(VIEW_KEY, next)
    } catch {
      // sin almacenamiento: vuelve a «Uno por uno» al recargar
    }
  }

  function openFromTable(cedula) {
    setOpenCedula(cedula)
    setFromTable(true)
    setView('one')
  }

  function decided(info) {
    setLast(info.decision === 'returned' ? null : info)
    if (info.decision === 'returned') setNotice(`Devolviste a ${info.name} para corregir: le llega a «${source.name}» en «Por corregir».`)
    setPending((p) => p && { ...p, rows: p.rows.filter((r) => r.cedula !== info.cedula) })
    setOpenCedula(null)
    if (fromTable) {
      setFromTable(false)
      setView('table')
    }
    loadPending()
    onChanged?.()
  }

  async function returnMany(cedulas, form) {
    const res = await api.post(`${base}/return`, { cedulas, ...form })
    setLast(null)
    setPending((p) => p && { ...p, rows: p.rows.filter((r) => !cedulas.includes(r.cedula)) })
    setNotice(`Devolviste ${n(res.data.returned)} para corregir: le llegan a «${source.name}» en «Por corregir».`)
    loadPending()
    onChanged?.()
  }

  function skip() {
    if (currentCedula === null) return
    setSkipped(new Set([...pendingSkipped, currentCedula]))
    setOpenCedula(null)
    if (fromTable) {
      setFromTable(false)
      setView('table')
    }
  }

  async function undo() {
    if (!last) return
    try {
      await api.post(`${base}/records/${encodeURIComponent(last.cedula)}/undo`)
      const cedula = last.cedula
      setLast(null)
      await loadPending()
      setOpenCedula(cedula)
      setView('one')
      onChanged?.()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo deshacer')
    }
  }

  const row = rows.find((r) => r.cedula === currentCedula)
  const progress = view === 'one' && pending ? groupProgress(pending.groups, rows, row, pendingSkipped) : null
  const names = source.coordinators.map((c) => titleCaseName(c.name))

  return (
    <div className="space-y-3 min-w-0">
      <p className="text-[14px] text-ink-2">
        Te la asignó el Super Admin: {names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}` : names[0]}.
        Primero cada coordinador y sus líderes, después los afiliados de cada líder.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Cómo ver lo que falta"
            options={[
              ['one', 'Uno por uno'],
              ['table', 'Tabla'],
            ]}
            value={view}
            onChange={changeView}
          />
          {source.coordinators.length > 1 && (
            <label>
              <span className="sr-only">Coordinador</span>
              <select
                value={coordinator}
                onChange={(e) => setCoordinator(e.target.value)}
                className="h-10 rounded-card-sm border border-hairline bg-surface px-3 text-[14px] text-ink"
              >
                <option value="">Todos sus coordinadores</option>
                {source.coordinators.map((c) => (
                  <option key={c.cedula} value={c.cedula}>
                    {titleCaseName(c.name)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {fromTable && view === 'one' && (
          <button type="button" onClick={() => changeView('table')} className="min-h-9 text-[14px] font-medium text-accent hover:underline">
            ‹ Volver a la tabla
          </button>
        )}
      </div>
      {last && (
        <div role="status" className="rounded-card-sm bg-field px-3.5 py-2.5 text-[14px] text-ink flex items-center gap-3">
          <span className="flex-1 min-w-0">
            {DECISIONS[last.decision].done}: <b>{last.name}</b>
          </span>
          <button type="button" onClick={undo} className="shrink-0 text-accent font-semibold">
            Deshacer
          </button>
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-card-sm bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-[14px] text-amber-900 flex items-center gap-3"
        >
          <span className="flex-1 min-w-0">↩ {notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Cerrar aviso" className="shrink-0 text-amber-900/80">
            ×
          </button>
        </div>
      )}
      {error && <p className="rounded-card-sm bg-red-50 px-3.5 py-2.5 text-[14px] text-bad">{error}</p>}
      {!pending && !error && <p className="text-[14px] text-ink-2">Cargando…</p>}

      {pending && view === 'table' && (
        <CampaignTable
          rows={rows}
          groups={pending.groups}
          skipped={pendingSkipped}
          truncated={pending.truncated}
          sourceName={source.name}
          onOpen={openFromTable}
          onReturn={returnMany}
        />
      )}

      {pending && view === 'one' && (
        <>
          {progress && (
            <div className="rounded-card bg-surface shadow-card-sm px-4 py-3">
              <p className="text-[13px] text-ink-2">
                {titleCaseName(progress.coordinatorName)} › <b className="text-ink">{progress.title}</b>
              </p>
              <div className="flex justify-between text-[13px] text-ink mt-1">
                <span>{progressLine(progress)}</span>
                <span className="text-ink-2">{progress.percent}%</span>
              </div>
              <div
                className="h-1.5 rounded-full bg-field mt-1.5 overflow-hidden"
                role="progressbar"
                aria-label={`Verificados de ${progress.title}`}
                aria-valuenow={progress.percent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="h-full rounded-full bg-ok transition-all duration-500" style={{ width: `${progress.percent}%` }} />
              </div>
            </div>
          )}
          {record === undefined && currentCedula !== null && <p className="text-[14px] text-ink-2">Cargando…</p>}
          {record === null && (
            <div className="rounded-card bg-surface shadow-card-sm p-6 text-center">
              {pendingSkipped.size > 0 ? (
                <>
                  <p className="text-[17px] font-semibold text-ink">
                    Solo te {pendingSkipped.size === 1 ? 'queda el que saltaste' : `quedan los ${n(pendingSkipped.size)} que saltaste`}
                  </p>
                  <button
                    type="button"
                    onClick={() => setSkipped(new Set())}
                    className="mt-3 h-10 px-4 rounded-full border border-hairline text-[14px] font-medium text-ink"
                  >
                    Revisar {pendingSkipped.size === 1 ? 'el que saltaste' : 'los que saltaste'}
                  </button>
                </>
              ) : (
                <>
                  <p className="text-[17px] font-semibold text-ink">✓ No hay nada por verificar de «{source.name}»</p>
                  <p className="text-[14px] text-ink-2 mt-1">Lo que la campaña corrija o agregue te aparece aquí solo.</p>
                </>
              )}
            </div>
          )}
          {record && (
            <CampaignRecordCard
              key={record.cedula}
              base={base}
              sourceName={source.name}
              record={record}
              onDecided={decided}
              onSkip={skip}
            />
          )}
        </>
      )}
    </div>
  )
}

function CampaignRecordCard({ base, sourceName, record, onDecided, onSkip }) {
  const [data, setData] = useState(() => Object.fromEntries(['cedula', ...FIELDS].map((k) => [k, record[k] ?? ''])))
  const [copied, setCopied] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [returning, setReturning] = useState(false)
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState(false)
  const name = `${record.firstName ?? ''} ${record.lastName ?? ''}`.trim()
  const namesOk = data.firstName.trim() && data.lastName.trim() && !personProblem(data)

  async function returnIt(form) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await api.post(`${base}/return`, { cedulas: [record.cedula], ...form })
      onDecided({ cedula: record.cedula, name, decision: 'returned' })
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo devolver. Revisa la conexión e inténtalo otra vez.')
      setBusy(false)
    }
  }

  async function decide(decision) {
    if (busy) return
    if (decision !== 'rejected' && !namesOk) return setError('Faltan los nombres o los apellidos')
    if (decision === 'rejected' && !reason) return setError('Escoge el motivo')
    if (decision === 'rejected' && reason === 'other' && !note.trim()) return setError('Escribe el motivo')
    setBusy(true)
    setError('')
    const fields = decision === 'rejected' ? {} : Object.fromEntries(FIELDS.map((k) => [k, cleanPayload(data)[k] ?? '']))
    try {
      await api.post(`${base}/records/${encodeURIComponent(record.cedula)}`, {
        decision,
        reason: reason || undefined,
        note: note.trim() || undefined,
        ...fields,
      })
      const shown = decision === 'rejected' ? name : `${data.firstName} ${data.lastName}`.trim().toUpperCase()
      onDecided({ cedula: record.cedula, name: shown, decision })
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo guardar. Revisa la conexión e inténtalo otra vez.')
      setBusy(false)
    }
  }

  return (
    <article className="rounded-card bg-surface shadow-card-sm p-4" aria-label={`Verificar a ${name}`}>
      <p className="text-[12px] text-ink-2">
        <span className="inline-block rounded-full bg-field px-2 py-0.5 text-ink font-medium capitalize">{record.role}</span> · de{' '}
        <b className="text-ink">{titleCaseName(record.coordinatorName)}</b>
        {record.leaderName ? ` · líder ${titleCaseName(record.leaderName)}` : ''}
      </p>
      {record.corrected && (
        <p className="mt-2 rounded-card-sm border border-blue-200 bg-blue-50 px-3 py-2 text-[13px] text-blue-950">
          <b>
            ✓ Corregido por «{sourceName}»{record.corrected.by ? ` (${titleCaseName(record.corrected.by)})` : ''} · {whenText(record.corrected.at)}
          </b>
          <span className="block mt-0.5">Se le había pedido: {record.corrected.asked}</span>
          {record.corrected.previousCedula && (
            <span className="block mt-0.5">
              Antes tenía la cédula <b>{record.corrected.previousCedula}</b>: confirma que la nueva corresponda al nombre.
            </span>
          )}
        </p>
      )}
      {record.alerts?.length > 0 && (
        <ul className="mt-2 space-y-1.5" aria-label="Avisos">
          {record.alerts.map((a) => (
            <li key={a.kind} className={`rounded-card-sm border px-3 py-2 text-[13px] ${ALERT_TONES[a.tone] ?? ALERT_TONES.info}`}>
              {a.text}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <div>
          <p className="text-[12px] text-ink-2">Cédula</p>
          <p className="text-[26px] font-semibold tracking-wide text-ink tabular-nums leading-tight">{record.cedula}</p>
        </div>
        <button
          type="button"
          onClick={async () => setCopied(await copyText(record.cedula))}
          className="h-10 px-4 rounded-full border border-accent/40 text-accent text-[14px] font-semibold hover:bg-field"
        >
          {copied ? '✓ Copiada' : 'Copiar'}
        </button>
      </div>
      <p className="text-[13px] text-ink-2 mt-1">Búscala donde la revisas y confirma que corresponda a este nombre.</p>

      <div className={`mt-3 grid gap-4 ${record.photo ? 'md:grid-cols-[180px_minmax(0,1fr)]' : ''}`}>
        {record.photo && (
          <button type="button" onClick={() => setZoom(true)} className="self-start" aria-label="Ver la foto grande">
            <img
              src={record.photo}
              alt="Foto de la persona"
              className="w-full max-h-56 object-contain rounded-card-sm bg-field border border-hairline"
            />
            <span className="block text-[12px] text-ink-2 mt-1">Toca para verla grande</span>
          </button>
        )}
        <div className="min-w-0">
          <PersonFields
            data={data}
            onChange={(k, v) => setData((p) => ({ ...p, [k]: v }))}
            omit={OMIT}
            cedula={{ readOnly: true, hidden: true }}
          />
          <PersonProblem data={data} />
          <p className="text-[12px] text-ink-2">
            Lo que corrijas aquí queda en «{sourceName}», con tu nombre. La cédula no se cambia: si está mal, devuélvela.
          </p>
        </div>
      </div>

      {error && <p className="text-[13px] text-bad mt-2 mb-1">{error}</p>}

      {rejecting ? (
        <div className="mt-2 rounded-card-sm border border-red-200 bg-red-50/60 p-3">
          <p className="text-[14px] font-semibold text-ink">¿Por qué no entra?</p>
          <div className="mt-2 space-y-1" role="radiogroup" aria-label="Motivo">
            {REJECT_OPTIONS.map(([value, label]) => (
              <label key={value} className="flex items-center gap-3 py-1.5 text-[15px] text-ink">
                <input
                  type="radio"
                  name={`motivo-${record.cedula}`}
                  checked={reason === value}
                  onChange={() => {
                    setReason(value)
                    setError('')
                  }}
                  className="w-5 h-5 accent-red-600"
                />
                {label}
              </label>
            ))}
          </div>
          {reason === 'other' && (
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
              autoFocus
              placeholder="Escribe el motivo"
              aria-label="El motivo"
              className="mt-2 h-11 w-full rounded-card-sm border border-hairline bg-surface px-3 text-[15px] text-ink"
            />
          )}
          <p className="text-[12px] text-ink-2 mt-2">No entra a tu campaña. Si es algo que la campaña puede arreglar, mejor devuélvela.</p>
          <div className="flex gap-2 mt-3">
            <button
              type="button"
              onClick={() => setRejecting(false)}
              className="flex-1 h-11 rounded-full border border-hairline text-[15px] font-medium text-ink"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => decide('rejected')}
              disabled={busy}
              className="flex-1 h-11 rounded-full bg-red-600 hover:bg-red-700 text-white text-[15px] font-semibold disabled:opacity-50"
            >
              {busy ? 'Guardando…' : 'No entra'}
            </button>
          </div>
        </div>
      ) : returning ? (
        <div className="mt-2">
          <ReturnForm
            busy={busy}
            error={error}
            options={CAMPAIGN_RETURN_OPTIONS}
            title="¿Qué tiene que corregir?"
            to={`«${sourceName}»`}
            intro={`Le llega a «${sourceName}» en «Por corregir», con lo que marques. Cuando lo arregle, vuelve solo a tu lista marcado «Corregido».`}
            onCancel={() => setReturning(false)}
            onSubmit={returnIt}
          />
        </div>
      ) : (
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => decide('ok')}
            disabled={busy || !namesOk}
            className="h-12 rounded-card-sm bg-ok text-white text-[15px] font-semibold disabled:opacity-50"
          >
            {DECISIONS.ok.label}
          </button>
          <button
            type="button"
            onClick={() => decide('unlisted')}
            disabled={busy || !namesOk}
            className="min-h-12 px-2 rounded-card-sm bg-amber-100 text-amber-900 border border-amber-300 text-[14px] font-semibold disabled:opacity-50"
          >
            {DECISIONS.unlisted.label}
          </button>
          <button
            type="button"
            onClick={() => {
              setRejecting(true)
              setError('')
            }}
            disabled={busy}
            className="h-12 rounded-card-sm bg-red-50 text-bad border border-red-200 text-[15px] font-semibold disabled:opacity-50"
          >
            {DECISIONS.rejected.label}
          </button>
          <button
            type="button"
            onClick={() => {
              setReturning(true)
              setError('')
            }}
            disabled={busy}
            className="sm:col-span-3 min-h-11 rounded-card-sm border border-blue-300 text-blue-900 bg-surface text-[14px] font-semibold hover:bg-blue-50 disabled:opacity-50"
          >
            ↩ Devolver para corregir{' '}
            <span className="font-normal text-ink-2">· la cédula u otro dato está mal y «{sourceName}» lo arregla</span>
          </button>
        </div>
      )}
      {!rejecting && !returning && (
        <p className="mt-2 text-[12px] text-ink-2">
          ⚠ entra a tu campaña y queda para verificarla después.{' '}
          <button type="button" onClick={onSkip} className="text-accent font-medium">
            Saltar esta ›
          </button>
        </p>
      )}

      {zoom && (
        <div
          className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-4"
          onClick={() => setZoom(false)}
          role="dialog"
          aria-label="Foto grande"
        >
          <img src={record.photo} alt="Foto de la persona" className="max-w-full max-h-full object-contain rounded-card-sm" />
          <button
            type="button"
            onClick={() => setZoom(false)}
            aria-label="Cerrar"
            className="absolute top-3 right-3 w-11 h-11 rounded-full bg-white/90 text-ink text-2xl"
          >
            ×
          </button>
        </div>
      )}
    </article>
  )
}

// La tabla: todo lo que falta, para buscar, ver los avisos de un vistazo y
// devolver varios a la vez. Tocar un nombre lo abre en «Uno por uno».
function CampaignTable({ rows, groups, skipped, truncated, sourceName, onOpen, onReturn }) {
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('')
  const [chip, setChip] = useState('all')
  const [shown, setShown] = useState(STEP)
  const [marked, setMarked] = useState(() => new Set())
  const [returning, setReturning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const list = filterCampaignRows(rows, { query, group, chip, skipped })
  const visible = list.slice(0, shown)
  const markedNow = [...marked].filter((c) => rows.some((r) => r.cedula === c))
  const counts = {
    all: rows.length,
    alerts: rows.filter((r) => r.alerts?.length > 0).length,
    skipped: rows.filter((r) => skipped.has(r.cedula)).length,
  }
  const toggle = (cedula) =>
    setMarked((prev) => {
      const next = new Set(prev)
      if (next.has(cedula)) next.delete(cedula)
      else next.add(cedula)
      return next
    })

  async function submitReturn(form) {
    setBusy(true)
    setError('')
    try {
      await onReturn(markedNow, form)
      setMarked(new Set())
      setReturning(false)
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo devolver. Revisa la conexión e inténtalo otra vez.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-card bg-surface shadow-card-sm p-3 sm:p-4 space-y-3" aria-label="Lo que falta verificar">
      <div className="flex flex-wrap gap-2">
        {[
          ['all', 'Por verificar'],
          ['alerts', 'Con aviso'],
          ['skipped', 'Saltados'],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={chip === id}
            onClick={() => setChip(id)}
            className={`h-9 px-3 rounded-full text-[13px] font-medium border ${
              chip === id ? 'bg-accent text-white border-accent' : 'bg-surface text-ink border-hairline hover:bg-field'
            }`}
          >
            {label} · {n(counts[id])}
          </button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_260px]">
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setShown(STEP)
          }}
          placeholder="Buscar por nombre, cédula o celular"
          aria-label="Buscar"
          className="h-11 w-full rounded-card-sm border border-hairline bg-field px-3 text-[15px] text-ink"
        />
        <select
          value={group}
          onChange={(e) => {
            setGroup(e.target.value)
            setShown(STEP)
          }}
          aria-label="Grupo"
          className="h-11 w-full rounded-card-sm border border-hairline bg-surface px-3 text-[14px] text-ink"
        >
          <option value="">Todos los grupos</option>
          {groups.map((g) => (
            <option key={g.key} value={g.key}>
              {titleCaseName(g.coordinatorName)} › {groupTitle(g)} ({n(g.pending)})
            </option>
          ))}
        </select>
      </div>

      {markedNow.length > 0 &&
        (returning ? (
          <ReturnForm
            count={markedNow.length}
            busy={busy}
            error={error}
            options={CAMPAIGN_RETURN_OPTIONS}
            title="¿Qué tienen que corregir?"
            to={`«${sourceName}»`}
            intro={`Les llegan a «${sourceName}» en «Por corregir», con lo que marques. Cuando los arregle, vuelven solos a tu lista.`}
            onCancel={() => setReturning(false)}
            onSubmit={submitReturn}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-2 rounded-card-sm bg-field px-3 py-2">
            <span className="text-[14px] text-ink flex-1 min-w-0">
              {markedNow.length === 1 ? '1 marcada' : `${n(markedNow.length)} marcadas`}
            </span>
            <button type="button" onClick={() => setMarked(new Set())} className="h-9 px-3 text-[14px] text-ink-2">
              Quitar marcas
            </button>
            <button
              type="button"
              onClick={() => setReturning(true)}
              className="h-9 px-4 rounded-full border border-blue-300 text-blue-900 bg-surface text-[14px] font-semibold"
            >
              ↩ Devolver para corregir
            </button>
          </div>
        ))}

      {list.length === 0 ? (
        <p className="py-6 text-center text-[14px] text-ink-2">
          {rows.length === 0 ? '✓ No hay nada por verificar.' : 'Nada con ese filtro.'}
        </p>
      ) : (
        <ul className="divide-y divide-hairline">
          {visible.map((r) => (
            <li key={r.cedula} className="flex items-start gap-3 py-2.5">
              <input
                type="checkbox"
                checked={marked.has(r.cedula)}
                onChange={() => toggle(r.cedula)}
                aria-label={`Marcar a ${r.firstName} ${r.lastName}`}
                className="w-5 h-5 mt-1 accent-blue-600 shrink-0"
              />
              <div className="flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => onOpen(r.cedula)}
                  className="text-left text-[15px] font-semibold text-accent hover:underline"
                >
                  {r.firstName} {r.lastName}
                </button>
                <p className="text-[13px] text-ink-2">
                  <span className="capitalize">{r.role}</span> · CC {r.cedula}
                  {r.phone ? ` · ${r.phone}` : ''}
                  {r.leaderName ? ` · líder ${titleCaseName(r.leaderName)}` : ''}
                  {r.corrected ? ' · Corregido' : ''}
                  {skipped.has(r.cedula) ? ' · Saltado' : ''}
                </p>
                {r.alerts?.length > 0 && (
                  <p className="mt-1 flex flex-wrap gap-1">
                    {r.alerts.map((a) => (
                      <span
                        key={a.kind}
                        className={`rounded-full border px-2 py-0.5 text-[12px] ${ALERT_TONES[a.tone] ?? ALERT_TONES.info}`}
                      >
                        {ALERT_SHORT[a.kind] ?? a.kind}
                      </span>
                    ))}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {list.length > shown && (
        <button type="button" onClick={() => setShown((s) => s + STEP)} className="w-full h-11 text-[14px] font-medium text-accent">
          Ver {n(Math.min(STEP, list.length - shown))} más (van {n(shown)} de {n(list.length)})
        </button>
      )}
      {truncated && <p className="text-[12px] text-ink-2">Se muestran los primeros 500. Cuando los verifiques, salen los siguientes.</p>}
    </section>
  )
}

export default CampaignVerify
