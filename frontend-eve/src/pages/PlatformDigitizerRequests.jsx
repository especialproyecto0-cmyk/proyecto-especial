import { useRef, useState } from 'react'
import api from '../api/axios.js'
import { whenText } from '../utils/digitizers.js'
import { foldText } from '../utils/affiliateSearch.js'
import CampaignDigitizationRow from './PlatformCampaignDigitizers.jsx'
import { matchesWords } from '../utils/search.js'

// Super Admin › Digitación: todo lo de usuarios de digitación en un lugar.
// Arriba lo que espera respuesta (los Admins solicitan usuarios; se aprueban
// los mismos, más o menos, o no, con un motivo que ellos ven — aprobar suma
// al cupo). Abajo cada campaña: su cupo, sus usuarios y si puede solicitarlos.
// Al final, lo ya respondido. Ver DigitizersService.

const TYPE_LABEL = { concejal: 'Concejal', edil: 'Edil' }
const n = (v) => Number(v ?? 0).toLocaleString('es-CO')
const dateLabel = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' }) : '')

function PlatformDigitizerRequests({ data, onChanged, focusCampaignId = null }) {
  const [showDecided, setShowDecided] = useState(false)
  if (!data) return <p className="text-sm text-gray-500">Cargando…</p>
  return (
    <div className="space-y-6">
      <section aria-labelledby="dig-pending">
        <SectionTitle id="dig-pending">Por responder ({data.pending.length})</SectionTitle>
        {data.pending.length === 0 ? (
          <p className="text-sm text-gray-500 bg-white rounded-lg shadow px-4 py-3">No hay solicitudes esperando.</p>
        ) : (
          <div className="space-y-3">
            {data.pending.map((r) => (
              <PendingRequest key={r.id} request={r} onChanged={onChanged} />
            ))}
          </div>
        )}
      </section>

      <CampaignsSection campaigns={data.campaigns ?? []} focusCampaignId={focusCampaignId} onChanged={onChanged} />

      {data.decided.length > 0 && (
        <section>
          <button
            type="button"
            onClick={() => setShowDecided((v) => !v)}
            aria-expanded={showDecided}
            className="text-xs font-semibold uppercase tracking-wide text-gray-400 hover:text-gray-600"
          >
            Respondidas ({data.decided.length}) {showDecided ? '▾' : '▸'}
          </button>
          {showDecided && (
            <ul className="mt-2 bg-white rounded-lg shadow px-4 divide-y divide-gray-100">
              {data.decided.map((r) => (
                <li key={r.id} className="py-2 flex flex-wrap gap-x-3 gap-y-0.5 justify-between text-sm">
                  <span className="font-medium text-gray-800">{r.campaign?.name ?? 'Campaña eliminada'}</span>
                  <span className="text-gray-500">
                    {r.status === 'approved'
                      ? `✓ ${r.approvedCount} aprobado${r.approvedCount === 1 ? '' : 's'}`
                      : `✋ No${r.decisionNote ? ` · «${r.decisionNote}»` : ''}`}{' '}
                    · {whenText(r.decidedAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}

function SectionTitle({ id, children }) {
  return (
    <h2 id={id} className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-2">
      {children}
    </h2>
  )
}

// Cada campaña en una fila. Por defecto, solo las que tienen cupo o usuarios
// (las demás, en «Todas»), con buscador cuando son muchas.
function CampaignsSection({ campaigns, focusCampaignId, onChanged }) {
  const withUsers = campaigns.filter((c) => c.quota > 0 || c.digitizers > 0)
  const focusHidden = focusCampaignId !== null && !withUsers.some((c) => c.id === focusCampaignId)
  const [filter, setFilter] = useState(withUsers.length === 0 || focusHidden ? 'all' : 'with')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(() => new Set(focusCampaignId !== null ? [focusCampaignId] : []))
  const scrolled = useRef(false)

  const q = foldText(query)
  const list = (filter === 'with' ? withUsers : campaigns).filter((c) => matchesWords(query, c.name))
  const toggle = (id) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  // Desde «Gestionar ›» en Campañas: esa campaña abierta y a la vista
  const focusRef = (el) => {
    if (el && !scrolled.current) {
      scrolled.current = true
      el.scrollIntoView({ block: 'center' })
    }
  }

  const tab = (id, label) => (
    <button
      key={id}
      type="button"
      role="tab"
      aria-selected={filter === id}
      onClick={() => setFilter(id)}
      className={`px-3 py-1.5 rounded-md text-xs ${filter === id ? 'bg-white text-gray-900 font-semibold shadow-sm' : 'text-gray-600'}`}
    >
      {label}
    </button>
  )
  return (
    <section aria-labelledby="dig-campaigns">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <h2 id="dig-campaigns" className="flex-1 text-xs font-semibold uppercase tracking-wide text-gray-400">
          Campañas
        </h2>
        <div role="tablist" aria-label="Qué campañas" className="inline-flex gap-0.5 rounded-lg bg-gray-200 p-0.5">
          {tab('with', `Con usuarios (${withUsers.length})`)}
          {tab('all', `Todas (${campaigns.length})`)}
        </div>
        {campaigns.length > 5 && (
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar campaña…"
            aria-label="Buscar campaña"
            className="w-full sm:w-56 border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          />
        )}
      </div>
      <div className="bg-white rounded-lg shadow">
        <div className="hidden sm:flex items-center gap-3 px-3 py-2 border-b border-gray-100 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
          <span className="flex-1 flex gap-4">
            <span className="flex-1">Campaña</span>
            <span className="w-32">Usuarios</span>
            <span className="w-20">Hoy</span>
          </span>
          <span className="w-36">Puede solicitarlos</span>
          <span className="w-8" />
        </div>
        {list.length === 0 ? (
          <p className="px-4 py-3 text-sm text-gray-500">
            {q ? `Ninguna campaña con «${query}».` : 'Ninguna campaña tiene usuarios de digitación todavía. Míralas en «Todas».'}
          </p>
        ) : (
          <ul>
            {list.map((c) => (
              <CampaignDigitizationRow
                key={c.id}
                campaign={c}
                open={open.has(c.id)}
                onToggleOpen={() => toggle(c.id)}
                onChanged={onChanged}
                rowRef={c.id === focusCampaignId ? focusRef : undefined}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

function PendingRequest({ request: r, onChanged }) {
  const [count, setCount] = useState(r.count)
  const [rejecting, setRejecting] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const c = r.campaign

  async function send(path, body) {
    setBusy(true)
    setError('')
    try {
      await api.post(`/platform/digitizer-requests/${r.id}/${path}`, body)
      onChanged()
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo guardar')
      setBusy(false)
    }
  }

  return (
    <article className="bg-white rounded-lg shadow p-4" aria-label={`Solicitud de ${c?.name ?? 'campaña'}`}>
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <p className="font-medium text-gray-800">{c?.name ?? 'Campaña eliminada'}</p>
          <p className="text-sm text-gray-500">
            pide <b className="text-gray-800">{r.count === 1 ? '1 usuario' : `${r.count} usuarios`}</b>
            {c?.quota ? ' más' : ''}
            {r.until ? ` hasta el ${dateLabel(r.until)}` : ''} · {whenText(r.createdAt)}
          </p>
        </div>
        {c && (
          <span
            className={`text-xs px-2 py-0.5 rounded-full ${c.type === 'edil' ? 'bg-blue-100 text-blue-700' : 'bg-purple-100 text-purple-700'}`}
          >
            {TYPE_LABEL[c.type] ?? c.type}
          </span>
        )}
      </div>
      {r.reason && <p className="mt-2 text-sm italic text-gray-700 bg-gray-50 rounded px-3 py-2">«{r.reason}»</p>}
      {c && (
        <p className="mt-2 flex flex-wrap gap-1.5 text-xs text-gray-600">
          <span className="bg-gray-100 rounded px-2 py-1">{n(c.affiliates)} afiliados</span>
          <span className="bg-gray-100 rounded px-2 py-1">
            {c.quota ? `${n(c.digitizers)} de ${n(c.quota)} usuarios` : 'Sin usuarios de digitación todavía'}
          </span>
          <span className="bg-gray-100 rounded px-2 py-1">Pidió: {r.requestedByName || r.requestedBy}</span>
        </p>
      )}

      {rejecting ? (
        <div className="mt-3 space-y-2">
          <label className="block text-xs text-gray-600">
            Motivo (lo ve quien pidió)
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              maxLength={500}
              autoFocus
              className="mt-1 w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
            />
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => send('reject', { note })}
              className="text-sm bg-red-600 text-white px-4 py-2 rounded hover:bg-red-700 disabled:opacity-50"
            >
              No aprobar
            </button>
            <button type="button" onClick={() => setRejecting(false)} className="text-sm text-gray-500 px-2">
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="text-xs text-gray-600 flex items-center gap-2">
            Aprobar
            <input
              type="number"
              min="1"
              max="999"
              value={count}
              onChange={(e) => setCount(Math.min(999, Math.max(1, Number(e.target.value) || 1)))}
              className="w-20 border border-gray-300 rounded px-2 py-2 text-sm text-center focus:outline-none focus:ring-2 focus:ring-purple-400"
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => send('approve', { count })}
            className="text-sm bg-purple-600 text-white px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
          >
            Aprobar {count}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setRejecting(true)}
            className="text-sm border border-red-200 text-red-700 px-4 py-2 rounded hover:bg-red-50 disabled:opacity-50"
          >
            No aprobar…
          </button>
        </div>
      )}
      {error && (
        <p className="text-sm text-red-600 mt-2" role="alert">
          {error}
        </p>
      )}
    </article>
  )
}

export default PlatformDigitizerRequests
