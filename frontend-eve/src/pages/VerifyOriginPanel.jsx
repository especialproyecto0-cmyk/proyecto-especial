import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { whenText } from '../utils/digitizers.js'
import { foldText } from '../utils/affiliateSearch.js'
import { Segmented, control } from './assignmentsUi.jsx'
import VerifyReturnsPanel from './VerifyReturnsPanel.jsx'
import ReplacePersonPhoto from './ReplacePersonPhoto.jsx'
import { matchesWords } from '../utils/search.js'

// «Verificación» (Admin de la campaña de origen): otra campaña la está verificando antes de integrarla. Todo lo que pasó con
// su gente: el resumen (cuántos entraron, esperan, por corregir, no entraron y por verificar; por coordinador y por qué no
// entraron), «Por corregir» (VerifyReturnsPanel), «No entraron» (con «Corregir y pedir revisión» si pudo ser un error) y
// «Entraron». Lo decidió la otra campaña: nunca se dice qué digitador (para que nadie lo presione). Ver backend
// campaign-verify/verify-origin.service.ts.

const n = (value) => (value ?? 0).toLocaleString('es-CO')
const pct = (part, total) => (total > 0 ? Math.max(0, Math.min(100, (part / total) * 100)) : 0)
const card = 'bg-surface rounded-card shadow-card-sm p-4'
const PAGE = 50
const nameOf = (r) => titleCaseName(`${r.firstName ?? ''} ${r.lastName ?? ''}`)

async function downloadExcel(params, fallbackName) {
  const res = await api.get('/verify-returns/export.xlsx', { params, responseType: 'blob' })
  const disposition = res.headers?.['content-disposition'] ?? ''
  const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? fallbackName
  const url = URL.createObjectURL(res.data)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

function ExcelButton({ params, name }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <span className="inline-flex flex-col items-end">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          setError('')
          try {
            await downloadExcel(params, name)
          } catch {
            setError('No se pudo descargar. Revisa la conexión.')
          } finally {
            setBusy(false)
          }
        }}
        className="min-h-10 px-4 rounded-full border border-accent/40 text-accent text-[14px] font-semibold hover:bg-field disabled:opacity-50"
      >
        {busy ? 'Preparando…' : 'Descargar Excel'}
      </button>
      {error && <span className="text-[12px] text-bad mt-1">{error}</span>}
    </span>
  )
}

function VerifyOriginPanel({ status, onChange }) {
  const [tab, setTab] = useState('summary')
  const [summary, setSummary] = useState(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState({}) // al saltar del resumen a una lista: { coordinator?, reason?, mode? }

  const loadSummary = useCallback(
    () =>
      api
        .get('/verify-returns/summary')
        .then((res) => {
          setSummary(res.data)
          setError('')
        })
        .catch((err) => setError(err.response?.data?.message || 'No se pudo cargar el resumen. Revisa la conexión.')),
    [],
  )
  useEffect(() => {
    loadSummary()
  }, [loadSummary])

  const destination = summary?.destination?.name ?? status?.destination?.name ?? 'La otra campaña'
  const t = summary?.totals
  const go = (next, f = {}) => {
    setFilter(f)
    setTab(next)
    window.scrollTo?.({ top: 0 })
  }
  const changed = () => {
    loadSummary()
    onChange?.()
  }
  const tabs = [
    ['summary', 'Resumen'],
    ['returned', `Por corregir${t ? ` · ${n(t.returned)}` : ''}`],
    ['rejected', `No entraron${t ? ` · ${n(t.rejected)}` : ''}`],
    ['integrated', `Entraron${t ? ` · ${n(t.integrated)}` : ''}`],
  ]

  return (
    <div className="space-y-4 max-w-5xl">
      <div>
        <h2 className="text-[22px] font-bold text-ink">Verificación de «{destination}»</h2>
        <p className="text-[14px] text-ink-2 mt-1">
          «{destination}» revisa a tu gente, persona por persona, antes de integrarla. Aquí ves todo: lo que entró, lo que tienes que
          corregir y lo que no entró.
        </p>
      </div>
      <Segmented label="Verificación" value={tab} onChange={(next) => go(next)} options={tabs} />
      {error && (
        <p role="alert" className="text-[14px] text-bad bg-bad/10 rounded-card-sm px-3 py-2">
          {error}
        </p>
      )}
      {tab === 'summary' &&
        (summary ? (
          <Summary summary={summary} destination={destination} onGo={go} />
        ) : (
          !error && <p className="text-[14px] text-ink-2">Cargando…</p>
        ))}
      {tab === 'returned' && <VerifyReturnsPanel status={status} onChange={changed} />}
      {tab === 'rejected' && (
        <Rejected key={JSON.stringify(filter)} summary={summary} initial={filter} destination={destination} onChanged={changed} />
      )}
      {tab === 'integrated' && <Integrated key={JSON.stringify(filter)} summary={summary} initial={filter} destination={destination} />}
    </div>
  )
}

function Summary({ summary, destination, onGo }) {
  const t = summary.totals
  const [allCoords, setAllCoords] = useState(false)
  const [query, setQuery] = useState('')
  const tiles = [
    ['integrated', 'Entraron', t.integrated, `ya están en «${destination}»`, 'bg-ok', 'integrated'],
    ['approved', 'Aprobados', t.approved, 'entran en la próxima integración', 'bg-ok/50', 'waiting'],
    ['returned', 'Por corregir', t.returned, 'te toca a ti', 'bg-warn', 'returned'],
    ['rejected', 'No entraron', t.rejected, 'cada uno con su motivo', 'bg-bad', 'rejected'],
    ['pending', 'Por verificar', t.pending, 'todavía no los revisan', 'bg-hairline', null],
  ]
  const q = foldText(query).trim()
  const coords = summary.coordinators.filter((c) => matchesWords(query, c.name, c.cedula))
  const shownCoords = allCoords || q ? coords.slice(0, 300) : coords.slice(0, 8)
  const maxReason = Math.max(1, ...summary.reasons.map((r) => r.n))
  const open = (key) => {
    if (key === 'integrated') onGo('integrated', { mode: 'in' })
    else if (key === 'waiting') onGo('integrated', { mode: 'waiting' })
    else if (key) onGo(key)
  }
  return (
    <>
      {t.returned > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-card-sm border border-warn/40 bg-warn/10 px-4 py-3">
          <p className="flex-1 min-w-[220px] text-[14px] text-ink">
            <b>Te devolvieron {n(t.returned)} para corregir.</b> Cuando los corrijas, vuelven solos a la verificación y pueden entrar en la
            próxima integración.
          </p>
          <button
            type="button"
            onClick={() => onGo('returned')}
            className="min-h-10 px-4 rounded-full bg-warn text-white text-[14px] font-semibold"
          >
            Corregir ahora
          </button>
        </div>
      )}
      <section aria-label="Tu campaña, persona por persona" className={`${card} space-y-3`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[17px] font-semibold text-ink">Tu campaña: {t.total === 1 ? '1 persona' : `${n(t.total)} personas`}</h3>
          <span className="text-[13px] text-ink-2">
            {summary.lastIntegratedAt
              ? `Última integración: ${whenText(summary.lastIntegratedAt)} · entraron ${n(t.integrated)}`
              : 'Todavía no se ha integrado nada'}
          </span>
        </div>
        <div
          className="flex h-3.5 rounded-full overflow-hidden bg-hairline"
          role="img"
          aria-label={tiles.map(([, label, value]) => `${label}: ${n(value)}`).join(', ')}
        >
          {tiles.slice(0, 4).map(([key, , value, , tone]) => (
            <span key={key} className={tone} style={{ width: `${pct(value, t.total)}%` }} />
          ))}
        </div>
        <div className="grid gap-2.5 grid-cols-2 md:grid-cols-5">
          {tiles.map(([key, label, value, hint, tone, link]) => {
            const body = (
              <>
                <span className="flex items-center gap-1.5 text-[13px] text-ink">
                  <span aria-hidden="true" className={`w-2.5 h-2.5 rounded-sm ${tone}`} />
                  {label}
                </span>
                <span className="block text-[22px] font-bold text-ink">{n(value)}</span>
                <span className="block text-[12px] text-ink-2">{hint}</span>
              </>
            )
            const box = `flex flex-col items-start justify-start text-left rounded-card-sm border px-3 py-2.5 ${key === 'returned' && value > 0 ? 'border-warn/40 bg-warn/5' : 'border-hairline'}`
            return link && value > 0 ? (
              <button key={key} type="button" onClick={() => open(link)} className={`${box} hover:bg-field`}>
                {body}
              </button>
            ) : (
              <div key={key} className={box}>
                {body}
              </div>
            )
          })}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-start">
        <section aria-label="Por coordinador" className={`${card} space-y-3`}>
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="flex-1 text-[17px] font-semibold text-ink">Por coordinador</h3>
            <ExcelButton params={{ what: 'coordinators' }} name="verificacion-por-coordinador.xlsx" />
          </div>
          <p className="text-[13px] text-ink-2">Para que cada coordinador sepa cómo va su gente. Toca un número para ver esas personas.</p>
          {summary.coordinators.length > 8 && (
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar coordinador"
              aria-label="Buscar coordinador"
              className={`${control} w-full`}
            />
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-[14px]">
              <thead>
                <tr className="text-[12px] text-ink-2 text-right">
                  <th className="text-left font-semibold py-2">Coordinador</th>
                  <th className="font-semibold">Personas</th>
                  <th className="font-semibold">Entraron</th>
                  <th className="font-semibold">Aprobados</th>
                  <th className="font-semibold">Por corregir</th>
                  <th className="font-semibold">No entraron</th>
                  <th className="font-semibold">Por verificar</th>
                </tr>
              </thead>
              <tbody>
                {shownCoords.map((c) => (
                  <tr key={c.cedula} className="border-t border-hairline text-right">
                    <td className="text-left py-2.5 text-ink">{titleCaseName(c.name)}</td>
                    <td className="text-ink">{n(c.total)}</td>
                    <td>
                      <NumberLink value={c.integrated} onClick={() => onGo('integrated', { mode: 'in', coordinator: c.cedula })} />
                    </td>
                    <td>
                      <NumberLink value={c.approved} onClick={() => onGo('integrated', { mode: 'waiting', coordinator: c.cedula })} />
                    </td>
                    <td className={c.returned > 0 ? 'font-semibold text-warn' : 'text-ink-2'}>{n(c.returned)}</td>
                    <td>
                      <NumberLink value={c.rejected} onClick={() => onGo('rejected', { coordinator: c.cedula })} />
                    </td>
                    <td className="text-ink-2">{n(c.pending)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!q && summary.coordinators.length > 8 && (
            <button type="button" onClick={() => setAllCoords((v) => !v)} className="text-[14px] font-medium text-accent hover:underline">
              {allCoords ? 'Ver menos' : `Ver los ${n(summary.coordinators.length)} coordinadores`}
            </button>
          )}
        </section>

        <section aria-label="Por qué no entraron" className={`${card} space-y-3`}>
          <h3 className="text-[17px] font-semibold text-ink">
            Por qué no entraron <span className="font-normal text-ink-2">· {n(t.rejected)}</span>
          </h3>
          {summary.reasons.length === 0 ? (
            <p className="text-[14px] text-ink-2">Por ahora no han dejado a nadie por fuera.</p>
          ) : (
            <ul className="space-y-2.5">
              {summary.reasons.map((r) => (
                <li key={r.reason}>
                  <button type="button" onClick={() => onGo('rejected', { reason: r.reason })} className="w-full text-left group">
                    <span className="flex justify-between gap-3 text-[13px] text-ink">
                      <span className="group-hover:underline">{r.label}</span>
                      <b>{n(r.n)}</b>
                    </span>
                    <span aria-hidden="true" className="mt-1 block h-1.5 rounded-full bg-hairline overflow-hidden">
                      <span className="block h-full rounded-full bg-bad" style={{ width: `${pct(r.n, maxReason)}%` }} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  )
}

function NumberLink({ value, onClick }) {
  if (!value) return <span className="text-ink-2">0</span>
  return (
    <button type="button" onClick={onClick} className="text-accent hover:underline">
      {n(value)}
    </button>
  )
}

// Una lista por páginas del servidor (con filtros)
function usePaged(path, params) {
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(null)
  const [loadedKey, setLoadedKey] = useState(null) // los filtros de lo que se ve (distintos: cargando)
  const [moreBusy, setMoreBusy] = useState(false)
  const [error, setError] = useState('')
  const key = JSON.stringify(params)
  const load = useCallback(
    (offset = 0) =>
      api
        .get(path, { params: { ...JSON.parse(key), limit: PAGE, offset } })
        .then((res) => {
          setRows((prev) => (offset === 0 ? res.data.rows : [...prev, ...res.data.rows]))
          setTotal(res.data.total)
          setError('')
        })
        .catch((err) => setError(err.response?.data?.message || 'No se pudo cargar. Revisa la conexión.'))
        .finally(() => {
          setLoadedKey(key)
          setMoreBusy(false)
        }),
    [path, key],
  )
  useEffect(() => {
    load(0)
  }, [load])
  const loading = loadedKey !== key || moreBusy
  return {
    rows,
    total,
    loading,
    error,
    more: () => {
      setMoreBusy(true)
      load(rows.length)
    },
    reload: () => load(0),
  }
}

function Filters({ summary, coordinator, setCoordinator, query, setQuery, children }) {
  return (
    <div className="flex flex-wrap gap-2 items-center">
      {children}
      {summary?.coordinators?.length > 1 && (
        <select
          value={coordinator}
          onChange={(e) => setCoordinator(e.target.value)}
          aria-label="Coordinador"
          className={`${control} max-w-[260px]`}
        >
          <option value="">Todos los coordinadores</option>
          {summary.coordinators.map((c) => (
            <option key={c.cedula} value={c.cedula}>
              {titleCaseName(c.name)}
            </option>
          ))}
        </select>
      )}
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Buscar por nombre o cédula"
        aria-label="Buscar"
        className={`${control} flex-1 min-w-[200px]`}
      />
    </div>
  )
}

function Rejected({ summary, initial, destination, onChanged }) {
  const [reason, setReason] = useState(initial.reason ?? '')
  const [coordinator, setCoordinator] = useState(initial.coordinator ?? '')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(null)
  const [notice, setNotice] = useState('')
  const params = { reason: reason || undefined, coordinator: coordinator || undefined, q: query.trim() || undefined }
  const list = usePaged('/verify-returns/rejected', params)
  const chips = [
    ['', 'Todos', summary?.totals?.rejected ?? list.total ?? 0],
    ...(summary?.reasons ?? []).map((r) => [r.reason, r.label, r.n]),
  ]
  return (
    <section aria-label="No entraron" className={`${card} space-y-3`}>
      <p className="text-[14px] text-ink">
        Lo decidió «{destination}». Si fue un error (por ejemplo, la cédula sí es de esa persona), corrige el dato y pide que lo revisen
        otra vez. Lo definitivo, como un fallecido o un menor de edad, solo se informa.
      </p>
      <div role="group" aria-label="Motivo" className="flex flex-wrap gap-1.5">
        {chips.map(([id, label, count]) => (
          <button
            key={id || 'all'}
            type="button"
            aria-pressed={reason === id}
            onClick={() => setReason(id)}
            className={`min-h-9 px-3 rounded-full text-[13px] border ${reason === id ? 'bg-accent text-white border-accent font-semibold' : 'bg-surface text-ink border-hairline hover:bg-field'}`}
          >
            {label} · {n(count)}
          </button>
        ))}
      </div>
      <Filters summary={summary} coordinator={coordinator} setCoordinator={setCoordinator} query={query} setQuery={setQuery}>
        <ExcelButton params={{ what: 'rejected', ...params }} name="verificacion-no-entraron.xlsx" />
      </Filters>
      {notice && (
        <p role="status" className="text-[14px] text-ink bg-field rounded-card-sm px-3 py-2">
          {notice}
        </p>
      )}
      {list.error && <p className="text-[14px] text-bad">{list.error}</p>}
      <ul className="border border-hairline rounded-card-sm divide-y divide-hairline overflow-hidden">
        {list.rows.map((r) => (
          <li key={r.cedula} className={open === r.cedula ? 'bg-accent/5' : ''}>
            <div className="flex flex-wrap gap-x-4 gap-y-2 items-center px-3.5 py-3">
              <div className="flex-1 min-w-[200px]">
                <p className="text-[15px] font-semibold text-ink">
                  {nameOf(r)} <span className="font-normal text-ink-2">· {r.cedula}</span>
                </p>
                <p className="text-[13px] text-ink-2">
                  <span className="capitalize">{r.role}</span>
                  {r.leaderName ? ` de ${titleCaseName(r.leaderName)}` : ''}
                  {r.coordinatorName ? ` · coordinador ${titleCaseName(r.coordinatorName)}` : ''}
                </p>
              </div>
              <div className="w-full sm:w-72">
                <p className="text-[14px] font-semibold text-bad">✗ {r.reasonText}</p>
                <p className="text-[13px] text-ink-2">
                  {r.note ? `«${r.note}» · ` : ''}
                  {whenText(r.at)}
                  {r.askedBefore ? ' · ya habías pedido revisarlo' : ''}
                </p>
              </div>
              {r.canReview ? (
                <button
                  type="button"
                  onClick={() => setOpen(open === r.cedula ? null : r.cedula)}
                  aria-expanded={open === r.cedula}
                  className="min-h-10 px-4 rounded-full border border-accent/40 text-accent text-[13px] font-semibold hover:bg-field"
                >
                  {r.reason === 'duplicate' ? 'Pedir que lo revisen' : 'Corregir y pedir revisión'}
                </button>
              ) : (
                <span className="text-[13px] text-ink-2 sm:w-44 sm:text-center">Definitivo: solo se informa</span>
              )}
            </div>
            {open === r.cedula && (
              <ReviewForm
                row={r}
                onCancel={() => setOpen(null)}
                onDone={(text) => {
                  setOpen(null)
                  setNotice(text)
                  list.reload()
                  onChanged()
                }}
              />
            )}
          </li>
        ))}
        {!list.loading && list.rows.length === 0 && (
          <li className="px-3.5 py-4 text-[14px] text-ink-2">
            {reason || coordinator || query.trim() ? 'Nadie con ese filtro.' : 'Por ahora nadie quedó por fuera.'}
          </li>
        )}
      </ul>
      <More list={list} />
      <p className="text-[13px] text-ink-2">
        Lo que pidas revisar vuelve a «Por verificar» en «{destination}», marcado «La campaña pide revisarlo otra vez», con tu nota.
      </p>
    </section>
  )
}

function ReviewForm({ row, onCancel, onDone }) {
  const [cedula, setCedula] = useState(row.cedula)
  const [firstName, setFirstName] = useState(row.firstName ?? '')
  const [lastName, setLastName] = useState(row.lastName ?? '')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // No entró por la foto: aquí se le puede poner otra antes de pedir que lo revisen
  const byPhoto = row.reason === 'fake_photo'
  const [photo, setPhoto] = useState({ now: row.photo ?? null, changed: !!row.photoChanged })
  async function send() {
    if (note.trim().length < 5) return setError('Escribe por qué hay que revisarlo otra vez')
    setBusy(true)
    setError('')
    try {
      await api.post(`/verify-returns/${encodeURIComponent(row.cedula)}/review`, {
        cedula: cedula.trim() !== row.cedula ? cedula.trim() : undefined,
        firstName,
        lastName,
        note: note.trim(),
      })
      onDone(`Pediste revisar otra vez a ${titleCaseName(`${firstName} ${lastName}`)}: vuelve a la verificación con tu nota.`)
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo enviar. Revisa la conexión e inténtalo otra vez.')
      setBusy(false)
    }
  }
  const field = 'mt-1 h-11 w-full rounded-card-sm border border-hairline bg-surface px-3 text-[15px] text-ink'
  return (
    <div className="mx-3.5 mb-3.5 rounded-card-sm border border-accent/30 bg-surface p-3 space-y-3">
      <p className="text-[14px] font-semibold text-ink">Corrige y pide que lo revisen otra vez</p>
      {byPhoto && (
        <ReplacePersonPhoto
          cedula={row.cedula}
          name={titleCaseName(`${row.firstName ?? ''} ${row.lastName ?? ''}`)}
          photo={photo.now}
          changed={photo.changed}
          onChanged={(now) => setPhoto({ now, changed: true })}
        />
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-[12px] text-ink-2">
          Cédula
          <input
            value={cedula}
            onChange={(e) => setCedula(e.target.value.replace(/\D/g, ''))}
            disabled={!row.canChangeCedula}
            inputMode="numeric"
            className={`${field} disabled:bg-field`}
          />
          {!row.canChangeCedula && <span className="block mt-0.5">La de un líder o coordinador no se cambia aquí: de ella dependen sus afiliados o líderes y su usuario.</span>}
        </label>
        <label className="text-[12px] text-ink-2">
          Nombres
          <input value={firstName} onChange={(e) => setFirstName(e.target.value)} className={field} />
        </label>
        <label className="text-[12px] text-ink-2">
          Apellidos
          <input value={lastName} onChange={(e) => setLastName(e.target.value)} className={field} />
        </label>
      </div>
      <label className="block text-[12px] text-ink-2">
        Nota para quien lo revise
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={300}
          placeholder={
            byPhoto ? 'Ej.: le tomamos la foto otra vez; sí es ella' : 'Ej.: la cédula estaba mal escrita; ya la revisamos con la planilla'
          }
          className={field}
        />
      </label>
      {error && (
        <p role="alert" className="text-[14px] text-bad">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="min-h-11 px-4 rounded-full border border-hairline text-[15px] text-ink">
          Cancelar
        </button>
        <button
          type="button"
          onClick={send}
          disabled={busy}
          className="min-h-11 px-5 rounded-full bg-accent text-white text-[15px] font-semibold disabled:opacity-50"
        >
          {busy ? 'Enviando…' : 'Mandar a revisar'}
        </button>
      </div>
    </div>
  )
}

const PLACE_TEXT = {
  sameLeader: ['Con su mismo líder', 'text-ok'],
  otherLeader: ['Con otro líder', 'text-warn'],
  sameCoordinator: ['Líder, con su mismo coordinador', 'text-ok'],
  otherCoordinator: ['Líder, con otro coordinador', 'text-warn'],
  coordinator: ['Coordinador', 'text-ok'],
  there: ['Ya estaba', 'text-ink'],
}

function Integrated({ summary, initial, destination }) {
  const [mode, setMode] = useState(initial.mode ?? 'in')
  const [coordinator, setCoordinator] = useState(initial.coordinator ?? '')
  const [query, setQuery] = useState('')
  const params = { mode, coordinator: coordinator || undefined, q: query.trim() || undefined }
  const list = usePaged('/verify-returns/integrated', params)
  const t = summary?.totals
  return (
    <section aria-label="Entraron" className={`${card} space-y-3`}>
      <Segmented
        label="Cuáles"
        value={mode}
        onChange={setMode}
        options={[
          ['in', `Ya entraron${t ? ` · ${n(t.integrated)}` : ''}`],
          ['waiting', `Aprobados, esperan integrar${t ? ` · ${n(t.approved)}` : ''}`],
        ]}
      />
      <p className="text-[13px] text-ink-2">
        {mode === 'in'
          ? `Están en «${destination}»${summary?.lastIntegratedAt ? ` desde la integración de ${whenText(summary.lastIntegratedAt)}` : ''}.`
          : `Ya los aprobaron: entran a «${destination}» en la próxima integración (un afiliado, cuando aprueben a su líder).`}
      </p>
      <Filters summary={summary} coordinator={coordinator} setCoordinator={setCoordinator} query={query} setQuery={setQuery}>
        <ExcelButton params={{ what: mode === 'waiting' ? 'waiting' : 'integrated', ...params }} name="verificacion-entraron.xlsx" />
      </Filters>
      {list.error && <p className="text-[14px] text-bad">{list.error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-[14px]">
          <thead>
            <tr className="text-left text-[12px] text-ink-2 bg-field">
              <th className="font-semibold px-3 py-2">Persona</th>
              <th className="font-semibold px-3 py-2">En tu campaña</th>
              <th className="font-semibold px-3 py-2">{mode === 'in' ? `En «${destination}»` : 'Espera'}</th>
            </tr>
          </thead>
          <tbody>
            {list.rows.map((r) => {
              const [placeText, tone] = PLACE_TEXT[r.place?.kind] ?? PLACE_TEXT.there
              return (
                <tr key={r.cedula} className="border-t border-hairline align-top">
                  <td className="px-3 py-2.5">
                    <span className="block text-ink">{nameOf(r)}</span>
                    <span className="block text-[12px] text-ink-2">{r.cedula}</span>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="block text-ink capitalize">{r.role}</span>
                    <span className="block text-[12px] text-ink-2">
                      {r.leaderName
                        ? `de ${titleCaseName(r.leaderName)}`
                        : r.coordinatorName
                          ? `de ${titleCaseName(r.coordinatorName)}`
                          : ''}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    {mode === 'in' ? (
                      <>
                        <span className={`block ${tone}`}>{placeText}</span>
                        {r.place?.name && <span className="block text-[12px] text-ink-2">{titleCaseName(r.place.name)}</span>}
                        <span className="block text-[12px] text-ink-2">entró {whenText(r.at)}</span>
                      </>
                    ) : (
                      <span className="text-ink">
                        {r.waitsFor === 'leader'
                          ? 'A que aprueben a su líder'
                          : r.waitsFor === 'coordinator'
                            ? 'A que aprueben a su coordinador'
                            : 'La próxima integración'}
                      </span>
                    )}
                  </td>
                </tr>
              )
            })}
            {!list.loading && list.rows.length === 0 && (
              <tr>
                <td colSpan={3} className="px-3 py-4 text-ink-2">
                  {mode === 'in' ? 'Todavía no ha entrado nadie con ese filtro.' : 'Nadie esperando con ese filtro.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <More list={list} />
    </section>
  )
}

function More({ list }) {
  if (list.total === null) return list.loading ? <p className="text-[14px] text-ink-2">Cargando…</p> : null
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink-2">
      <span>
        {n(Math.min(list.rows.length, list.total))} de {n(list.total)}
      </span>
      {list.rows.length < list.total && (
        <button
          type="button"
          onClick={list.more}
          disabled={list.loading}
          className="min-h-10 px-4 rounded-full border border-accent/40 text-accent text-[14px] font-semibold disabled:opacity-50"
        >
          {list.loading ? 'Cargando…' : `Ver ${n(Math.min(PAGE, list.total - list.rows.length))} más`}
        </button>
      )}
    </div>
  )
}

export default VerifyOriginPanel
