import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import { PersonFields, PersonProblem } from './PersonFormFields.jsx'
import { cleanPayload, personProblem } from '../utils/personForm.js'
import { whenText } from '../utils/digitizers.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { attemptText, DECISIONS, REJECT_OPTIONS } from '../utils/coordinatorDigit.js'

// «Verificar» (el digitador con ese permiso): lo que digitan los
// coordinadores que le asignó el Admin, uno a la vez, del más viejo al más
// nuevo. Copia la cédula para buscarla donde la revise, completa los
// nombres, corrige lo demás (la cédula no) y decide: ✓ entra, ⚠ entra para
// verificar después (no aparece en ningún sistema), ✗ no entra (con su
// motivo). Al decidir sale el siguiente; la última decisión se puede deshacer.
// Ver backend-eve/src/digitizers/coordinator-digit.service.ts.

const OMIT = ['phone2', 'email', 'sex', 'birthDate']
const FIELDS = ['firstName', 'lastName', 'phone', 'address', 'neighborhood', 'municipality']
const n = (value) => (value ?? 0).toLocaleString('es-CO')

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

function CoordinatorVerify() {
  const [summary, setSummary] = useState(null)
  const [coordinator, setCoordinator] = useState('')
  const [record, setRecord] = useState(undefined) // undefined: cargando · null: no hay más
  const [error, setError] = useState('')
  const [last, setLast] = useState(null) // { id, name, decision } — para «Deshacer»
  const [skipped, setSkipped] = useState(0) // el último que saltó (0: ninguno)

  const loadSummary = useCallback(() => {
    api
      .get('/coordinator-verify')
      .then((res) => setSummary(res.data))
      .catch((err) => setError(err.response?.data?.message || 'No se pudo cargar. Revisa la conexión e inténtalo otra vez.'))
  }, [])

  const loadNext = useCallback(
    (after = 0) => {
      setSkipped(after)
      setRecord(undefined)
      api
        .get('/coordinator-verify/next', { params: { coordinator: coordinator || undefined, after: after || undefined } })
        .then((res) => {
          setRecord(res.data.record)
          setError('')
        })
        .catch((err) => {
          setRecord(null)
          setError(err.response?.data?.message || 'No se pudo cargar el siguiente. Revisa la conexión e inténtalo otra vez.')
        })
    },
    [coordinator],
  )

  useEffect(() => {
    loadSummary()
  }, [loadSummary])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- al cambiar de coordinador: «Cargando…» y el primero de él
    loadNext(0)
  }, [loadNext])
  // Sin nada en pantalla: cada 30 s mira si llegó algo nuevo
  useVisibleInterval(() => {
    if (record === null && !skipped) {
      loadSummary()
      loadNext(0)
    }
  }, 30_000)

  function decided(info) {
    setLast(info)
    loadSummary()
    loadNext(0)
  }

  async function undo() {
    if (!last) return
    try {
      await api.post(`/coordinator-verify/drafts/${last.id}/undo`)
      setLast(null)
      loadSummary()
      loadNext(0)
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo deshacer')
    }
  }

  if (!summary && !error) return <p className="text-[14px] text-ink-2">Cargando…</p>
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
  const current = coordinators.find((c) => c.cedula === coordinator)
  return (
    <div className="grid gap-3 lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start">
      <aside className="rounded-card bg-surface shadow-card-sm p-3" aria-label="Tus coordinadores">
        <p className="px-1 text-[12px] font-semibold uppercase tracking-wide text-ink-2">
          Por verificar · {n(total)}
          {summary?.today > 0 && <span className="normal-case font-normal"> · hoy verificaste {n(summary.today)}</span>}
        </p>
        <label className="lg:hidden block mt-2">
          <span className="sr-only">Coordinador</span>
          <select
            value={coordinator}
            onChange={(e) => setCoordinator(e.target.value)}
            className="h-11 w-full rounded-card-sm border border-hairline bg-field px-3 text-[15px] text-ink"
          >
            <option value="">Todos ({n(total)})</option>
            {coordinators.map((c) => (
              <option key={c.cedula} value={c.cedula}>
                {titleCaseName(c.name)} ({n(c.toVerify)}){c.withAlerts > 0 ? ` · ⚠ ${n(c.withAlerts)} con alerta` : ''}
              </option>
            ))}
          </select>
        </label>
        <ul className="hidden lg:block mt-1">
          {[{ cedula: '', name: 'Todos', toVerify: total }, ...coordinators].map((c) => (
            <li key={c.cedula || 'all'}>
              <button
                type="button"
                onClick={() => setCoordinator(c.cedula)}
                aria-pressed={coordinator === c.cedula}
                className={`w-full min-h-10 px-2.5 py-2 rounded-card-sm flex items-center gap-2 text-left text-[14px] ${
                  coordinator === c.cedula ? 'bg-accent/10 text-ink font-semibold' : 'text-ink hover:bg-field'
                }`}
              >
                <span className="flex-1 min-w-0">
                  <span className="block truncate">{c.cedula ? titleCaseName(c.name) : c.name}</span>
                  {c.withAlerts > 0 && (
                    <span className="block text-[12px] font-normal text-amber-800">⚠ {n(c.withAlerts)} con alerta</span>
                  )}
                </span>
                <span className={`text-[12px] ${c.toVerify ? 'text-ink' : 'text-ink-2'}`}>{n(c.toVerify)}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <div className="space-y-3 min-w-0">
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
        {error && <p className="rounded-card-sm bg-red-50 px-3.5 py-2.5 text-[14px] text-bad">{error}</p>}
        {record === undefined && <p className="text-[14px] text-ink-2">Cargando…</p>}
        {record === null && (
          <div className="rounded-card bg-surface shadow-card-sm p-6 text-center">
            <p className="text-[17px] font-semibold text-ink">
              {skipped ? 'No hay más después de los que saltaste' : '✓ No hay nada por verificar'}
              {current ? ` de ${titleCaseName(current.name)}` : ''}
            </p>
            <p className="text-[14px] text-ink-2 mt-1">
              {skipped ? 'Vuelve al principio para ver los que saltaste.' : 'Cuando tus coordinadores envíen más, aparece aquí solo.'}
            </p>
            {skipped > 0 && (
              <button
                type="button"
                onClick={() => loadNext(0)}
                className="mt-3 h-10 px-4 rounded-full border border-hairline text-[14px] font-medium text-ink"
              >
                Volver al principio
              </button>
            )}
          </div>
        )}
        {record && <RecordCard key={record.id} record={record} onDecided={decided} onSkip={() => loadNext(record.id)} />}
      </div>
    </div>
  )
}

function RecordCard({ record, onDecided, onSkip }) {
  const [data, setData] = useState(() => Object.fromEntries(['cedula', ...FIELDS].map((k) => [k, record[k] ?? ''])))
  const [copied, setCopied] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState(false)
  const typed = `${record.firstName} ${record.lastName}`
  const attempt = attemptText(record)
  const namesOk = data.firstName.trim() && data.lastName.trim() && !personProblem(data)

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
      setError(err.response?.data?.message || 'No se pudo guardar. Revisa la conexión e inténtalo otra vez.')
      setBusy(false)
    }
  }

  return (
    <article className="rounded-card bg-surface shadow-card-sm p-4" aria-label={`Registro de ${typed}`}>
      <p className="text-[12px] text-ink-2">
        De <b className="text-ink">{titleCaseName(record.coordinatorName)}</b> · líder {titleCaseName(record.leaderName)} · digitado{' '}
        {whenText(record.registeredAt)}
      </p>
      {attempt && (
        <p className="mt-2 rounded-card-sm border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          <b>{attempt}</b>
        </p>
      )}
      <RecordAlerts alerts={record.alerts} />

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
            Como lo escribió el coordinador: <b className="text-ink">{typed}</b>. Si está incompleto, escribe los nombres y apellidos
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
      ) : (
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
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
        </div>
      )}
      {!rejecting && (
        <p className="mt-2 text-[12px] text-ink-2">
          ⚠ entra a la base y queda en la lista del admin para verificarlo después.{' '}
          <button type="button" onClick={onSkip} className="text-accent font-medium">
            Saltar este ›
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

export default CoordinatorVerify

// Alertas de datos raros de este registro (ver backend digitizers/coordinator-alerts.ts):
// avisan, no deciden. «Ver cuáles»: los otros con el mismo dato.
function RecordAlerts({ alerts = [] }) {
  if (alerts.length === 0) return null
  const serious = alerts.some((a) => a.tone !== 'info')
  return (
    <div
      role="status"
      className={`mt-2 rounded-card-sm border px-3 py-2.5 text-[13.5px] ${serious ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-hairline bg-field text-ink-2'}`}
    >
      {serious && <p className="font-semibold">⚠ Revisa antes de decidir</p>}
      <ul className={`${serious ? 'mt-1' : ''} space-y-1.5`}>
        {alerts.map((a, i) => (
          <li key={`${a.kind}-${i}`} className={a.tone === 'bad' ? 'font-medium' : a.tone === 'info' ? 'text-ink-2' : ''}>
            {a.text}
            {a.others?.length > 0 && (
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
