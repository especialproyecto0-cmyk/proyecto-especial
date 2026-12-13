import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../api/axios.js'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import { PersonFields, PersonProblem } from './PersonFormFields.jsx'
import { Segmented } from './assignmentsUi.jsx'
import ReturnForm from './ReturnForm.jsx'
import { cleanPayload, personProblem } from '../utils/personForm.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { whenText } from '../utils/digitizers.js'
import { DECISIONS } from '../utils/coordinatorDigit.js'
import { ALERT_TONES, CAMPAIGN_REJECT_OPTIONS, CAMPAIGN_RETURN_OPTIONS, groupAlerts, keepSkipped, nextCedula, packetTitle, shortcutFor } from '../utils/campaignVerify.js'
import CampaignWorkTable from './CampaignWorkTable.jsx'
import VerifyGroupSheet from './VerifyGroupSheet.jsx'

// Verificar una campaña entera antes de integrarla (ver backend
// campaign-verify/verify-rules.ts). Le llega su paquete solo (un coordinador
// con sus líderes, o los afiliados de un líder; al terminarlo, el siguiente).
// «Uno por uno» (con atajos: 1 ✓ · 2 ⚠ · 3 ✗ · 4 ↩ · S saltar) y «Tabla»
// (corregir en la celda, decidir varios; ver CampaignWorkTable). Copia la
// cédula, confirma que corresponda al nombre, corrige lo demás (la cédula no)
// y decide: ✓ · ⚠ · ✗ · ↩ devolver a la campaña de origen («Por corregir»).
// Los avisos de celular o dirección repetidos abren «Ver los N»
// (VerifyGroupSheet). Lo que corrige queda en la campaña de origen.

const OMIT = ['phone2', 'email', 'sex', 'birthDate']
const FIELDS = ['firstName', 'lastName', 'phone', 'address', 'neighborhood', 'municipality']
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
  const [group, setGroup] = useState(null) // «Ver los N»: { key (la cédula), kind }
  const [pending, setPending] = useState(null) // { rows, groups, truncated }
  const [view, setView] = useState(readView)
  const [openCedula, setOpenCedula] = useState(null)
  const [fromTable, setFromTable] = useState(false)
  const [record, setRecord] = useState(undefined) // undefined: cargando · null: no hay más
  const [error, setError] = useState('')
  const [last, setLast] = useState(null) // { cedula, name, decision } — para «Deshacer»
  const [skipped, setSkipped] = useState(() => new Set())
  const [notice, setNotice] = useState('')
  const [arrived, setArrived] = useState(0) // personas nuevas que se le sumaron al paquete abierto
  const lastPacket = useRef(null) // { start, joined } de la última vez, para saber si llegó alguien
  const changed = useRef(onChanged) // para poner al día el menú sin volver a pedir el paquete en cada render
  useEffect(() => {
    changed.current = onChanged
  }, [onChanged])

  const loadPending = useCallback(() => {
    return api
      .get(`${base}/pending`)
      .then((res) => {
        const p = res.data.packet
        const before = lastPacket.current
        const start = p ? String(p.heldAt) : null
        if (!p || !before || before.start !== start) setArrived(0)
        else if (p.joined > before.joined) {
          setArrived((n) => n + p.joined - before.joined)
          changed.current?.() // el menú también cuenta las nuevas
        }
        lastPacket.current = p ? { start, joined: p.joined ?? 0 } : null
        setPending(res.data)
        setError('')
      })
      .catch((err) => setError(err.response?.data?.message || 'No se pudo cargar lo que falta. Revisa la conexión e inténtalo otra vez.'))
  }, [base])

  useEffect(() => {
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

  // Cada 30 s mira si llegó algo: lo corregido vuelve y lo nuevo de su líder se suma al final del paquete.
  // En «Uno por uno» se queda en la persona que está mirando (no salta aunque otro la decida).
  useVisibleInterval(() => {
    if (!ready) return
    if (view === 'one' && currentCedula !== null) setOpenCedula(currentCedula)
    loadPending()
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

  // La tabla y «Ver los N» guardan solos: después, su paquete otra vez (y lo del menú)
  async function refresh() {
    setLast(null)
    await loadPending()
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

  const packet = pending?.packet ?? null
  const packetPercent = packet && packet.total > 0 ? Math.round((packet.done / packet.total) * 100) : 0

  return (
    <div className="space-y-3 min-w-0">
      {packet && (
        <section aria-label="Tu paquete" className="rounded-card bg-surface shadow-card-sm px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="text-[15px] text-ink">
              <span className="text-[12px] font-semibold tracking-wide text-ink-2 mr-2">TU PAQUETE</span>
              <b>{packetTitle(packet)}</b>
              {packet.leaderName && <span className="text-ink-2"> · coordinador {titleCaseName(packet.coordinatorName)}</span>}
            </p>
            <span className="text-[13px] text-ink-2">
              Vas en {n(Math.min(packet.total, packet.done + 1))} de {n(packet.total)}
              {pendingSkipped.size > 0 && ` · ${pendingSkipped.size === 1 ? '1 saltado' : `${n(pendingSkipped.size)} saltados`}`}
            </span>
          </div>
          <div
            className="h-1.5 rounded-full bg-field mt-2 overflow-hidden"
            role="progressbar"
            aria-label="Lo que llevas de tu paquete"
            aria-valuenow={packetPercent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="h-full rounded-full bg-accent transition-all duration-500" style={{ width: `${packetPercent}%` }} />
          </div>
          <p className="text-[12px] text-ink-2 mt-1.5">Al terminarlo te llega el siguiente solo.</p>
        </section>
      )}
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
            {DECISIONS[last.decision].done}: <b>{titleCaseName(last.name)}</b>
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
      {arrived > 0 && packet && (
        <div
          role="status"
          className="rounded-card-sm bg-surface shadow-card-sm border-l-4 border-accent px-3.5 py-2.5 text-[14px] text-ink flex items-center gap-3"
        >
          <span className="flex-1 min-w-0">
            {arrived === 1 ? 'Llegó 1 persona nueva' : `Llegaron ${n(arrived)} personas nuevas`} a tu paquete: «{source.name}»{' '}
            {arrived === 1 ? 'la' : 'las'} agregó a {packet.leaderName ? 'este líder' : 'este coordinador'}.{' '}
            {arrived === 1 ? 'Te sale' : 'Te salen'} al final.
          </span>
          <button type="button" onClick={() => setArrived(0)} aria-label="Cerrar aviso" className="shrink-0 text-ink-2">
            ×
          </button>
        </div>
      )}
      {error && <p className="rounded-card-sm bg-red-50 px-3.5 py-2.5 text-[14px] text-bad">{error}</p>}
      {!pending && !error && <p className="text-[14px] text-ink-2">Cargando…</p>}

      {pending && view === 'table' && rows.length > 0 && (
        <CampaignWorkTable
          base={base}
          rows={rows}
          skipped={pendingSkipped}
          sourceName={source.name}
          onOpen={openFromTable}
          onChanged={refresh}
          onGroup={setGroup}
        />
      )}
      {pending && view === 'table' && rows.length === 0 && (
        <div className="rounded-card bg-surface shadow-card-sm p-6 text-center">
          <p className="text-[17px] font-semibold text-ink">✓ Por ahora no hay nada por verificar de «{source.name}»</p>
          <p className="text-[14px] text-ink-2 mt-1">Lo que la campaña corrija o agregue te llega solo.</p>
        </div>
      )}
      {group && (
        <VerifyGroupSheet
          base={base}
          sourceName={source.name}
          focus={group.key}
          kind={group.kind}
          onClose={() => setGroup(null)}
          onChanged={refresh}
          onOpen={(cedula) => {
            setGroup(null)
            openFromTable(cedula)
          }}
        />
      )}

      {pending && view === 'one' && (
        <>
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
                  <p className="text-[17px] font-semibold text-ink">✓ Por ahora no hay nada por verificar de «{source.name}»</p>
                  <p className="text-[14px] text-ink-2 mt-1">Lo que la campaña corrija o agregue te llega solo.</p>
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
              onGroup={setGroup}
            />
          )}
        </>
      )}
    </div>
  )
}

function CampaignRecordCard({ base, sourceName, record, onDecided, onSkip, onGroup }) {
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

  // Atajos: 1 ✓ · 2 ⚠ · 3 ✗ (motivo) · 4 ↩ (qué corregir) · S saltar. No mientras se escribe en un dato.
  // (se vuelve a escuchar en cada cambio: así usa lo que se ve ahora)
  useEffect(() => {
    const onKey = (event) => {
      if (busy || rejecting || returning || zoom || document.querySelector('[role="dialog"]')) return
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
      {record.review && (
        <p className="mt-2 rounded-card-sm border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-950">
          <b>«{sourceName}» pide revisarlo otra vez</b> · {whenText(record.review.at)}
          <span className="block mt-0.5">«{record.review.note}»</span>
          {record.review.was && <span className="block mt-0.5 text-amber-900/80">Antes había quedado: No entra — {record.review.was}</span>}
        </p>
      )}
      {record.alerts?.length > 0 && (
        <ul className="mt-2 space-y-1.5" aria-label="Avisos">
          {record.alerts.map((a) => {
            const canGroup = groupAlerts([a]).length > 0
            return (
              <li
                key={a.kind}
                className={`flex items-center gap-3 rounded-card-sm border px-3 py-2 text-[13px] ${ALERT_TONES[a.tone] ?? ALERT_TONES.info}`}
              >
                <span className="flex-1 min-w-0">{a.text}</span>
                {canGroup && onGroup && (
                  <button
                    type="button"
                    onClick={() => onGroup({ key: record.cedula, kind: a.kind })}
                    className="shrink-0 min-h-9 px-3 rounded-full bg-surface border border-current/30 font-semibold hover:underline"
                  >
                    Ver los {n(a.count)}
                  </button>
                )}
              </li>
            )
          })}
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
            {CAMPAIGN_REJECT_OPTIONS.map(([value, label]) => (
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
            className="sm:col-span-3 min-h-11 rounded-card-sm border border-blue-300 text-blue-900 bg-surface text-[14px] font-semibold hover:bg-blue-50 disabled:opacity-50"
          >
            ↩ Devolver para corregir <Kbd>4</Kbd>{' '}
            <span className="font-normal text-ink-2">· la cédula u otro dato está mal y «{sourceName}» lo arregla</span>
          </button>
        </div>
      )}
      {!rejecting && !returning && (
        <p className="mt-2 text-[12px] text-ink-2">
          ⚠ entra a tu campaña y queda para verificarla después.{' '}
          <button type="button" onClick={onSkip} className="text-accent font-medium">
            Saltar esta › <Kbd>S</Kbd>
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

// La tecla de un atajo, en el botón (no en el celular, que no tiene teclado)
function Kbd({ children }) {
  return (
    <kbd aria-hidden="true" className="hidden sm:inline-block ml-1.5 rounded-md bg-black/10 px-1.5 py-px text-[12px] font-semibold not-italic align-middle">
      {children}
    </kbd>
  )
}

export default CampaignVerify
