import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import { PersonFields, PersonProblem } from './PersonFormFields.jsx'
import { cleanPayload, personProblem } from '../utils/personForm.js'
import { whenText } from '../utils/digitizers.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { attemptText, CORRECTION_LABELS, DECISIONS, REJECT_OPTIONS } from '../utils/coordinatorDigit.js'
import { keepPending, leaderProgress, nextId, progressText, readSkipped, verifyGroups, writeSkipped } from '../utils/verifyQueue.js'
import { shortcutFor } from '../utils/campaignVerify.js'
import { coordinatorAdapter, coordinatorGroupAlerts } from '../utils/verifyAdapters.js'
import { Segmented } from './assignmentsUi.jsx'
import CampaignWorkTable from './CampaignWorkTable.jsx'
import VerifyGroupSheet from './VerifyGroupSheet.jsx'
import ReturnForm from './ReturnForm.jsx'
import { helperShortName } from '../utils/coordinatorHelpers.js'
import { correctedByVerifierText } from '../utils/coordinatorTeam.js'

// «Verificar» (el digitador con ese permiso): lo que digitan los
// coordinadores que le asignó el Admin, en dos vistas: «Uno por uno», de
// líder en líder (primero el líder con lo más viejo), diciendo en cuál va y
// cuántos le faltan; y «Tabla», todo en filas con lo repetido resaltado (al
// tocar una fila se abre ese registro). Lo saltado queda marcado y vuelve
// al final (ver utils/verifyQueue.js). Copia la cédula para buscarla donde
// la revise, completa los nombres, corrige lo demás (la cédula no) y decide:
// ✓ entra, ⚠ entra para verificar después (no aparece en ningún sistema),
// ✗ no entra (con su motivo). Al decidir sale el siguiente; la última
// decisión se puede deshacer.
// El admin usa esta misma pantalla (Cargas › Digitadores › Verificar): ve lo
// de todos los coordinadores, primero los que no tienen verificador («solo
// tú») y después los que sí («puedes ayudar»). Si dos abren el mismo
// registro, gana el primero que decide y al otro se le dice quién.
// Igual que al verificar otra campaña (sin el reparto en paquetes: cada
// coordinador tiene su verificador): «Uno por uno» con atajos (1 ✓ · 2 ⚠ ·
// 3 ✗ · 4 ↩ · S saltar), «Tabla» para corregir en la celda y decidir varios
// (CampaignWorkTable) y «Ver los N» en las alertas de grupo (VerifyGroupSheet).
// Ver backend-eve/src/digitizers/coordinator-digit.service.ts.

const OMIT = ['phone2', 'email', 'sex', 'birthDate']
const FIELDS = ['firstName', 'lastName', 'phone', 'address', 'neighborhood', 'municipality']
const n = (value) => (value ?? 0).toLocaleString('es-CO')
// Cómo se guarda desde la tabla y «Ver los N» (ver utils/verifyAdapters.js)
const ADAPTER = coordinatorAdapter()

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

const VIEW_KEY = 'eve:verificar:vista'
function readView() {
  try {
    return sessionStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'one'
  } catch {
    return 'one'
  }
}

// onChanged: después de cada decisión (el admin actualiza sus números)
function CoordinatorVerify({ onChanged }) {
  const [summary, setSummary] = useState(null)
  const [coordinator, setCoordinator] = useState('')
  const [pending, setPending] = useState(null) // { rows, leaders, truncated }: todo lo que falta, de líder en líder
  const [view, setView] = useState(readView) // 'one' (uno por uno) · 'table'
  const [openId, setOpenId] = useState(null) // el que se tocó en la tabla (null: el siguiente)
  const [fromTable, setFromTable] = useState(false)
  const [record, setRecord] = useState(undefined) // undefined: cargando · null: no hay más
  const [error, setError] = useState('')
  const [last, setLast] = useState(null) // { id, name, decision } — para «Deshacer»
  const [skipped, setSkipped] = useState(readSkipped) // los que saltó (en este equipo)
  const [group, setGroup] = useState(null) // «Ver los N»: { key (el número del registro), kind }

  const loadSummary = useCallback(() => {
    api
      .get('/coordinator-verify')
      .then((res) => setSummary(res.data))
      .catch((err) => setError(err.response?.data?.message || 'No se pudo cargar. Revisa la conexión e inténtalo otra vez.'))
  }, [])

  const loadPending = useCallback(() => {
    return api
      .get('/coordinator-verify/pending', { params: { coordinator: coordinator || undefined } })
      .then((res) => {
        setPending(res.data)
        setError('')
      })
      .catch((err) => setError(err.response?.data?.message || 'No se pudo cargar lo que falta. Revisa la conexión e inténtalo otra vez.'))
  }, [coordinator])

  useEffect(() => {
    loadSummary()
  }, [loadSummary])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- al cambiar de coordinador: «Cargando…» y lo suyo
    setPending(null)
    setOpenId(null)
    loadPending()
  }, [loadPending])

  const rows = pending?.rows ?? []
  const pendingSkipped = pending ? keepPending(skipped, rows) : skipped
  const currentId = openId ?? (pending ? nextId(rows, pendingSkipped) : null)
  const ready = pending !== null

  // El registro que toca (el siguiente, o el que se tocó en la tabla)
  useEffect(() => {
    if (!ready) return undefined
    if (currentId === null) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no queda nada (o solo saltados)
      setRecord(null)
      return undefined
    }
    let alive = true
    setRecord(undefined)
    api
      .get(`/coordinator-verify/drafts/${currentId}`)
      .then((res) => {
        if (!alive) return
        if (res.data.record) return setRecord(res.data.record)
        // Ya lo decidió alguien más: sale de la lista y sigue con el siguiente
        setPending((p) => p && { ...p, rows: p.rows.filter((r) => r.id !== currentId) })
        setOpenId(null)
      })
      .catch((err) => {
        if (!alive) return
        setRecord(null)
        setError(err.response?.data?.message || 'No se pudo cargar el registro. Revisa la conexión e inténtalo otra vez.')
      })
    return () => {
      alive = false
    }
  }, [currentId, ready])

  // Sin nada en pantalla, o mirando la tabla: cada 30 s mira si llegó algo
  // nuevo (lo que el coordinador corrigió vuelve a la lista)
  useVisibleInterval(() => {
    if (ready && (rows.length === 0 || view === 'table')) {
      loadSummary()
      loadPending()
    }
  }, 30_000)

  function saveSkipped(next) {
    setSkipped(next)
    writeSkipped(next)
  }

  function changeView(next) {
    setView(next)
    setFromTable(false)
    setOpenId(null)
    loadPending()
    try {
      sessionStorage.setItem(VIEW_KEY, next)
    } catch {
      // sin almacenamiento: vuelve a «Uno por uno» al recargar
    }
  }

  function openFromTable(id) {
    setOpenId(id)
    setFromTable(true)
    setView('one')
  }

  function decided(info) {
    setLast(info)
    gone(info.id)
  }

  // Ya no está por verificar (lo decidió esta persona u otra): sale de la lista y sigue
  function gone(id) {
    setPending((p) => p && { ...p, rows: p.rows.filter((r) => r.id !== id) })
    setOpenId(null)
    if (fromTable) {
      setFromTable(false)
      setView('table')
    }
    loadSummary()
    loadPending()
    onChanged?.()
  }

  // La tabla y «Ver los N» guardan solos: después, lo que falta otra vez (y los números)
  async function refresh() {
    setLast(null)
    loadSummary()
    await loadPending()
    onChanged?.()
  }

  function skip() {
    if (currentId === null) return
    saveSkipped(new Set([...pendingSkipped, currentId]))
    setOpenId(null)
    if (fromTable) {
      setFromTable(false)
      setView('table')
    }
  }

  async function undo() {
    if (!last) return
    try {
      await api.post(`/coordinator-verify/drafts/${last.id}/undo`)
      const id = last.id
      setLast(null)
      loadSummary()
      onChanged?.()
      await loadPending()
      setOpenId(id)
      setView('one')
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo deshacer')
    }
  }

  const admin = !!summary?.admin
  if (!summary && !error) return <p className="text-[14px] text-ink-2">Cargando…</p>
  if (admin && summary.coordinators.length === 0) {
    return (
      <div className="rounded-card bg-surface shadow-card-sm p-6 text-center">
        <p className="text-[17px] font-semibold text-ink">✓ No hay nada por verificar</p>
        <p className="text-[14px] text-ink-2 mt-1">Cuando los coordinadores o sus ayudantes envíen algo, aparece aquí, uno por uno.</p>
      </div>
    )
  }
  if (summary && summary.coordinators.length === 0) {
    return (
      <div className="rounded-card bg-surface shadow-card-sm p-6 text-center">
        <p className="text-[17px] font-semibold text-ink">Todavía no tienes coordinadores para verificar</p>
        <p className="text-[14px] text-ink-2 mt-1">
          Cuando el admin te asigne coordinadores, lo que ellos digiten te aparece aquí, uno por uno.
        </p>
      </div>
    )
  }
  const coordinators = summary?.coordinators ?? []
  const total = coordinators.reduce((sum, c) => sum + c.toVerify, 0)
  const groups = verifyGroups(coordinators, admin)
  const whose = (c) => (!admin ? '' : c.verifierName ? ` · lo verifica ${titleCaseName(c.verifierName)}` : ' · solo tú')
  const current = coordinators.find((c) => c.cedula === coordinator)
  const row = rows.find((r) => r.id === currentId)
  const progress = view === 'one' && pending ? leaderProgress(pending.leaders, rows, row, pendingSkipped) : null
  return (
    // En «Tabla», la tabla usa todo el ancho: los coordinadores se escogen arriba, en la lista desplegable
    <div className={`grid gap-3 ${view === 'table' ? '' : 'lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start'}`}>
      <aside className="rounded-card bg-surface shadow-card-sm p-3" aria-label={admin ? 'Coordinadores' : 'Tus coordinadores'}>
        <p className="px-1 text-[12px] font-semibold uppercase tracking-wide text-ink-2">
          Por verificar · {n(total)}
          {summary?.today > 0 && <span className="normal-case font-normal"> · hoy verificaste {n(summary.today)}</span>}
        </p>
        <label className={`block mt-2 ${view === 'table' ? 'sm:max-w-md' : 'lg:hidden'}`}>
          <span className="sr-only">Coordinador</span>
          <select
            value={coordinator}
            onChange={(e) => setCoordinator(e.target.value)}
            className="h-11 w-full rounded-card-sm border border-hairline bg-field px-3 text-[15px] text-ink"
          >
            <option value="">Todos ({n(total)})</option>
            {coordinators.map((c) => (
              <option key={c.cedula} value={c.cedula}>
                {titleCaseName(c.name)} ({n(c.toVerify)}){whose(c)}
                {c.withAlerts > 0 ? ` · ⚠ ${n(c.withAlerts)} con alerta` : ''}
              </option>
            ))}
          </select>
        </label>
        <div className={view === 'table' ? 'hidden' : 'hidden lg:block mt-1'}>
          <CoordinatorButton c={{ cedula: '', name: 'Todos', toVerify: total }} active={coordinator === ''} onPick={setCoordinator} />
          {groups.map(([title, list]) => (
            <div key={title || 'mine'}>
              {title && (
                <p
                  className={`px-2.5 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide ${
                    list[0].verifierName ? 'text-ink-2' : 'text-amber-800'
                  }`}
                >
                  {title}
                </p>
              )}
              <ul>
                {list.map((c) => (
                  <li key={c.cedula}>
                    <CoordinatorButton c={c} active={coordinator === c.cedula} onPick={setCoordinator} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        {admin && (
          <p className={`${view === 'table' ? 'hidden' : 'hidden lg:block'} mt-3 px-1 text-[12px] text-ink-2 leading-relaxed`}>
            Lo que decides queda «Verificó: el admin» y no se le suma a ningún verificador. Lo «Correcto» queda listo para integrar en
            Planillas.
          </p>
        )}
      </aside>

      <div className="space-y-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented
            label="Cómo ver lo que falta"
            options={[
              ['one', 'Uno por uno'],
              ['table', 'Tabla'],
            ]}
            value={view}
            onChange={changeView}
          />
          {fromTable && view === 'one' && (
            <button type="button" onClick={() => changeView('table')} className="min-h-9 text-[14px] font-medium text-accent hover:underline">
              ‹ Volver a la tabla
            </button>
          )}
        </div>
        {last && (
          <div role="status" className="rounded-card-sm bg-field px-3.5 py-2.5 text-[14px] text-ink flex items-center gap-3">
            <span className="flex-1 min-w-0">
              {DECISIONS[last.decision].done}: <b>{titleCaseName(last.name)}</b>
            </span>
            <button type="button" onClick={undo} className="shrink-0 text-accent font-semibold">
              Deshacer
            </button>
          </div>
        )}
        {error && <p className="rounded-card-sm bg-red-50 px-3.5 py-2.5 text-[14px] text-bad">{error}</p>}
        {!pending && !error && <p className="text-[14px] text-ink-2">Cargando…</p>}

        {pending && view === 'table' && rows.length > 0 && (
          <CampaignWorkTable
            adapter={ADAPTER}
            // El admin la ve con su menú lateral: del ancho de la página
            wide={!admin}
            rows={rows}
            skipped={pendingSkipped}
            truncated={pending.truncated}
            leaders={pending.leaders.map((l) => ({
              key: `${l.coordinatorCedula}|${l.leaderCedula}`,
              label: titleCaseName(l.leaderName),
              count: l.pending,
            }))}
            onOpen={openFromTable}
            onChanged={refresh}
            onGroup={setGroup}
          />
        )}
        {pending && view === 'table' && rows.length === 0 && (
          <div className="rounded-card bg-surface shadow-card-sm p-6 text-center">
            <p className="text-[17px] font-semibold text-ink">
              ✓ No hay nada por verificar{current ? ` de ${titleCaseName(current.name)}` : ''}
            </p>
            <p className="text-[14px] text-ink-2 mt-1">Cuando {admin ? 'los coordinadores' : 'tus coordinadores'} envíen más, aparece aquí solo.</p>
          </div>
        )}
        {group && (
          <VerifyGroupSheet
            adapter={ADAPTER}
            focus={group.key}
            kind={group.kind}
            onClose={() => setGroup(null)}
            onChanged={refresh}
            onOpen={(id) => {
              setGroup(null)
              openFromTable(id)
            }}
          />
        )}

        {pending && view === 'one' && (
          <>
            {progress && (
              <div className="rounded-card bg-surface shadow-card-sm px-4 py-3">
                <p className="text-[13px] text-ink-2">
                  {titleCaseName(progress.coordinatorName)} › líder <b className="text-ink">{titleCaseName(progress.leaderName)}</b>
                </p>
                <div className="flex justify-between text-[13px] text-ink mt-1">
                  <span>{progressText(progress)}</span>
                  <span className="text-ink-2">{progress.percent}%</span>
                </div>
                <div
                  className="h-1.5 rounded-full bg-field mt-1.5 overflow-hidden"
                  role="progressbar"
                  aria-label={`Verificados de ${titleCaseName(progress.leaderName)}`}
                  aria-valuenow={progress.percent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div className="h-full rounded-full bg-ok transition-all duration-500" style={{ width: `${progress.percent}%` }} />
                </div>
              </div>
            )}
            {record === undefined && currentId !== null && <p className="text-[14px] text-ink-2">Cargando…</p>}
            {record === null && (
              <div className="rounded-card bg-surface shadow-card-sm p-6 text-center">
                {pendingSkipped.size > 0 ? (
                  <>
                    <p className="text-[17px] font-semibold text-ink">
                      Solo te {pendingSkipped.size === 1 ? 'queda el que saltaste' : `quedan los ${n(pendingSkipped.size)} que saltaste`}
                      {current ? ` de ${titleCaseName(current.name)}` : ''}
                    </p>
                    <p className="text-[14px] text-ink-2 mt-1">Cuando quieras, revísalos.</p>
                    <button
                      type="button"
                      onClick={() => saveSkipped(new Set())}
                      className="mt-3 h-10 px-4 rounded-full border border-hairline text-[14px] font-medium text-ink"
                    >
                      Revisar {pendingSkipped.size === 1 ? 'el que saltaste' : 'los que saltaste'}
                    </button>
                  </>
                ) : (
                  <>
                    <p className="text-[17px] font-semibold text-ink">
                      ✓ No hay nada por verificar{current ? ` de ${titleCaseName(current.name)}` : ''}
                    </p>
                    <p className="text-[14px] text-ink-2 mt-1">
                      Cuando {admin ? 'los coordinadores' : 'tus coordinadores'} envíen más, aparece aquí solo.
                    </p>
                  </>
                )}
              </div>
            )}
            {record && (
              <RecordCard key={record.id} record={record} admin={admin} onDecided={decided} onGone={gone} onSkip={skip} onGroup={setGroup} />
            )}
          </>
        )}
      </div>
    </div>
  )
}

// Un coordinador en la lista de la izquierda (en computador)
function CoordinatorButton({ c, active, onPick }) {
  return (
    <button
      type="button"
      onClick={() => onPick(c.cedula)}
      aria-pressed={active}
      className={`w-full min-h-10 px-2.5 py-2 rounded-card-sm flex items-center gap-2 text-left text-[14px] ${
        active ? 'bg-accent/10 text-ink font-semibold' : 'text-ink hover:bg-field'
      }`}
    >
      <span className="flex-1 min-w-0">
        <span className="block truncate">{c.cedula ? titleCaseName(c.name) : c.name}</span>
        {c.verifierName && <span className="block truncate text-[12px] font-normal text-ink-2">Lo verifica {titleCaseName(c.verifierName)}</span>}
        {c.withAlerts > 0 && <span className="block text-[12px] font-normal text-amber-800">⚠ {n(c.withAlerts)} con alerta</span>}
      </span>
      <span className={`text-[12px] ${c.toVerify ? 'text-ink' : 'text-ink-2'}`}>{n(c.toVerify)}</span>
    </button>
  )
}

function RecordCard({ record, admin, onDecided, onGone, onSkip, onGroup }) {
  const [data, setData] = useState(() => Object.fromEntries(['cedula', ...FIELDS].map((k) => [k, record[k] ?? ''])))
  const [copied, setCopied] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [returning, setReturning] = useState(false) // «Devolver para corregir»
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState(false)
  const [taken, setTaken] = useState('') // «Este ya lo verificó Laura Torres»: otro llegó primero
  const typed = `${record.firstName} ${record.lastName}`
  const attempt = attemptText(record)
  const namesOk = data.firstName.trim() && data.lastName.trim() && !personProblem(data)

  // Atajos: 1 ✓ · 2 ⚠ · 3 ✗ (motivo) · 4 ↩ (qué corregir) · S saltar. No mientras se escribe en un dato.
  // (se vuelve a escuchar en cada cambio: así usa lo que se ve ahora)
  useEffect(() => {
    const onKey = (event) => {
      if (busy || rejecting || returning || zoom || taken || document.querySelector('[role="dialog"]')) return
      const action = shortcutFor(event)
      if (!action) return
      event.preventDefault()
      if (action === 'ok' || action === 'unlisted') decide(action)
      else if (action === 'rejected') {
        setRejecting(true)
        setError('')
      } else if (action === 'returned') {
        setReturning(true)
        setError('')
      } else if (action === 'skip') onSkip()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Vuelve al coordinador con lo que se marcó (ver ReturnForm)
  async function returnIt(form) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await api.post('/coordinator-verify/return', { ids: [record.id], ...form })
      onDecided({ id: record.id, name: typed, decision: 'returned' })
    } catch (err) {
      if (err.response?.status === 409) return setTaken(err.response.data?.message || 'Este ya lo verificó otra persona')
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
      await api.post(`/coordinator-verify/drafts/${record.id}`, {
        decision,
        reason: reason || undefined,
        note: note.trim() || undefined,
        ...fields,
      })
      const name = decision === 'rejected' ? typed : `${data.firstName} ${data.lastName}`.trim().toUpperCase()
      onDecided({ id: record.id, name, decision })
    } catch (err) {
      if (err.response?.status === 409) return setTaken(err.response.data?.message || 'Este ya lo verificó otra persona')
      setError(err.response?.data?.message || 'No se pudo guardar. Revisa la conexión e inténtalo otra vez.')
      setBusy(false)
    }
  }

  if (taken) {
    return (
      <article className="rounded-card bg-surface shadow-card-sm p-4 space-y-3" aria-label={`Registro de ${typed}`}>
        <div role="status" className="rounded-card-sm border border-blue-200 bg-blue-50 px-3.5 py-3">
          <p className="text-[14px] font-semibold text-blue-900">{taken}</p>
          <p className="text-[13px] text-blue-900 mt-0.5">Lo decidió mientras lo tenías abierto. No se cambió nada: sigues con el siguiente.</p>
        </div>
        <div className="opacity-60">
          <p className="text-[12px] text-ink-2">Cédula</p>
          <p className="text-[22px] font-semibold tracking-wide text-ink tabular-nums leading-tight">{record.cedula}</p>
          <p className="text-[14px] text-ink">{typed}</p>
        </div>
        <button
          type="button"
          onClick={() => onGone(record.id)}
          className="w-full h-12 rounded-card-sm bg-accent hover:bg-accent-hover text-white text-[15px] font-semibold"
        >
          Seguir con el siguiente
        </button>
      </article>
    )
  }

  return (
    <article className="rounded-card bg-surface shadow-card-sm p-4" aria-label={`Registro de ${typed}`}>
      <p className="text-[12px] text-ink-2">
        De <b className="text-ink">{titleCaseName(record.coordinatorName)}</b> · líder {titleCaseName(record.leaderName)} · digitado{' '}
        {whenText(record.registeredAt)}
      </p>
      {record.typedBy && (
        <p className="mt-1.5 inline-block rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[12px] font-medium text-blue-900">
          Digitó: {titleCaseName(record.typedBy)}
        </p>
      )}
      {attempt && (
        <p className="mt-2 rounded-card-sm border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          <b>{attempt}</b>
        </p>
      )}
      <CorrectedBox corrected={record.corrected} />
      <RecordAlerts alerts={record.alerts} onGroup={onGroup && ((kind) => onGroup({ key: record.id, kind }))} />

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

      <div className={`mt-3 grid gap-4 ${record.photo ? 'md:grid-cols-[180px_minmax(0,1fr)]' : ''}`}>
        {record.photo && (
          <button type="button" onClick={() => setZoom(true)} className="self-start" aria-label="Ver la foto grande">
            <img
              src={record.photo}
              alt="Foto del registro"
              className="w-full max-h-56 object-contain rounded-card-sm bg-field border border-hairline"
            />
            <span className="block text-[12px] text-ink-2 mt-1">Toca para verla grande</span>
          </button>
        )}
        <div className="min-w-0">
          <p className="mb-2 rounded-card-sm bg-field px-3 py-2 text-[13px] text-ink-2">
            Como lo escribió {record.typedBy ? helperShortName(record.typedBy) : 'el coordinador'}: <b className="text-ink">{typed}</b>. Si está incompleto, escribe los nombres y apellidos
            completos.
          </p>
          <PersonFields data={data} onChange={(k, v) => setData((p) => ({ ...p, [k]: v }))} omit={OMIT} cedula={{ readOnly: true, hidden: true }} />
          <PersonProblem data={data} />
        </div>
      </div>

      {error && <p className="text-[13px] text-bad mt-1 mb-2">{error}</p>}

      {rejecting ? (
        <div className="mt-2 rounded-card-sm border border-red-200 bg-red-50/60 p-3">
          <p className="text-[14px] font-semibold text-ink">¿Por qué no entra?</p>
          <div className="mt-2 space-y-1" role="radiogroup" aria-label="Motivo">
            {REJECT_OPTIONS.map(([value, label]) => (
              <label key={value} className="flex items-center gap-3 py-1.5 text-[15px] text-ink">
                <input
                  type="radio"
                  name={`motivo-${record.id}`}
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
          <p className="text-[12px] text-ink-2 mt-2">No entra a la base. Para corregirlo, el coordinador lo vuelve a digitar completo.</p>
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
          <ReturnForm busy={busy} error={error} onCancel={() => setReturning(false)} onSubmit={returnIt} />
        </div>
      ) : (
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => decide('ok')}
            disabled={busy || !namesOk}
            className="h-12 rounded-card-sm bg-ok text-white text-[15px] font-semibold disabled:opacity-50"
          >
            {DECISIONS.ok.label} <Kbd>1</Kbd>
          </button>
          <button
            type="button"
            onClick={() => decide('unlisted')}
            disabled={busy || !namesOk}
            className="min-h-12 px-2 rounded-card-sm bg-amber-100 text-amber-900 border border-amber-300 text-[14px] font-semibold disabled:opacity-50"
          >
            {DECISIONS.unlisted.label} <Kbd>2</Kbd>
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
            {DECISIONS.rejected.label} <Kbd>3</Kbd>
          </button>
          <button
            type="button"
            onClick={() => {
              setReturning(true)
              setError('')
            }}
            disabled={busy}
            className="sm:col-span-3 min-h-11 rounded-card-sm border border-amber-300 text-amber-900 bg-surface text-[14px] font-semibold hover:bg-amber-50 disabled:opacity-50"
          >
            {DECISIONS.returned.label} <Kbd>4</Kbd> <span className="font-normal text-ink-2">· un dato está mal y el coordinador lo arregla</span>
          </button>
        </div>
      )}
      {!rejecting && !returning && (
        <p className="mt-2 text-[12px] text-ink-2">
          {admin
            ? '⚠ entra a la base y queda en «Por verificar después» (Planillas).'
            : '⚠ entra a la base y queda en la lista del admin para verificarlo después.'}{' '}
          <button type="button" onClick={onSkip} className="text-accent font-medium">
            Saltar este › <Kbd>S</Kbd>
          </button>
          <span className="hidden sm:block mt-1">
            Atajos: 1 a 4 deciden y S salta. Funcionan cuando no estás escribiendo en un dato (Esc para salir del dato).
          </span>
        </p>
      )}

      {zoom && (
        <div
          className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-4"
          onClick={() => setZoom(false)}
          role="dialog"
          aria-label="Foto grande"
        >
          <img src={record.photo} alt="Foto del registro" className="max-w-full max-h-full object-contain rounded-card-sm" />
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

// La tecla de un atajo, en el botón (no en el celular, que no tiene teclado)
function Kbd({ children }) {
  return (
    <kbd aria-hidden="true" className="hidden sm:inline-block ml-1.5 rounded-md bg-black/10 px-1.5 py-px text-[12px] font-semibold not-italic align-middle">
      {children}
    </kbd>
  )
}

export default CoordinatorVerify

// Alertas de datos raros de este registro (ver backend digitizers/coordinator-alerts.ts):
// avisan, no deciden. «Ver los N»: los del mismo coordinador con el mismo dato
// (se deciden o devuelven de una vez); sin eso, «Ver cuáles» con los nombres.
function RecordAlerts({ alerts = [], onGroup }) {
  if (alerts.length === 0) return null
  const serious = alerts.some((a) => a.tone !== 'info')
  const grouped = new Set(coordinatorGroupAlerts(alerts))
  return (
    <div
      role="status"
      className={`mt-2 rounded-card-sm border px-3 py-2.5 text-[13.5px] ${serious ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-hairline bg-field text-ink-2'}`}
    >
      {serious && <p className="font-semibold">⚠ Revisa antes de decidir</p>}
      <ul className={`${serious ? 'mt-1' : ''} space-y-1.5`}>
        {alerts.map((a, i) => (
          <li key={`${a.kind}-${i}`} className={a.tone === 'bad' ? 'font-medium' : a.tone === 'info' ? 'text-ink-2' : ''}>
            {onGroup && grouped.has(a) ? (
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className="flex-1 min-w-[12rem]">{a.text}</span>
                <button
                  type="button"
                  onClick={() => onGroup(a.kind)}
                  className="shrink-0 min-h-9 px-3 rounded-full bg-surface border border-current/30 font-semibold hover:underline"
                >
                  Ver los {n(a.count)}
                </button>
              </span>
            ) : (
              a.text
            )}
            {!(onGroup && grouped.has(a)) && a.others?.length > 0 && (
              <details className="mt-0.5 font-normal">
                <summary className="cursor-pointer text-accent">Ver cuáles</summary>
                <p className="mt-0.5 text-ink-2">
                  {a.others.join(', ')}
                  {a.count - 1 > a.others.length ? ` y ${n(a.count - 1 - a.others.length)} más` : ''}
                </p>
              </details>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

// Se lo devolvieron al coordinador y lo corrigió: quién (el coordinador o su ayudante),
// qué se pidió y qué cambió
function CorrectedBox({ corrected }) {
  if (!corrected) return null
  return (
    <div role="status" className="mt-2 rounded-card-sm border border-blue-200 bg-blue-50 px-3 py-2.5 text-[13.5px] text-blue-900">
      <p className="font-semibold">
        ↩ {correctedByVerifierText(corrected.correctedBy)} · {whenText(corrected.at)}
      </p>
      <p className="mt-0.5">
        Se le pidió: {corrected.reason}
        {corrected.by ? ` (lo devolvió ${titleCaseName(corrected.by)})` : ''}
      </p>
      {corrected.changes.length === 0 ? (
        <p className="mt-1 font-medium">No cambió ningún dato: revisa si de verdad quedó bien.</p>
      ) : (
        <ul className="mt-1 space-y-0.5">
          {corrected.changes.map((c) => (
            <li key={c.key}>
              {CORRECTION_LABELS[c.key] ?? c.key}: antes <s className="text-blue-900/70">{c.before || '(vacío)'}</s> → ahora <b>{c.after || '(vacío)'}</b>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
