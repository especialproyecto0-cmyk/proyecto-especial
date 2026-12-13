import { useMemo, useState } from 'react'
import api from '../api/axios.js'
import usePagedList from '../hooks/usePagedList.js'
import Sheet from './Sheet.jsx'
import NotebookPersonSearch from './NotebookPersonSearch.jsx'
import { ContactBadge, ContactFace } from './ContactBits.jsx'
import { REJECT_OPTIONS, addResultText, canAdd, contactName, initials, reviewChips } from '../utils/contacts.js'
import { shortDate } from '../utils/notebook.js'
import { titleCaseName } from '../utils/homeSummary.js'

const PART = 200

// «Del Visor» (Validación del Admin): las personas que el Visor conoció y mandó desde sus Contactos
// para que entren como afiliados. Se revisan como cualquier afiliado nuevo y se agregan o no, una o
// varias a la vez (ver ADR 0009). Lo que no se agrega sigue en la libreta del Visor, con el motivo.
export default function VisorContactsPanel({ onCountChange }) {
  const [search, setSearch] = useState('')
  const [visor, setVisor] = useState('')
  const [version, setVersion] = useState(0)
  const [marked, setMarked] = useState(() => new Set())
  const [leaders, setLeaders] = useState(() => new Map())
  const [choosing, setChoosing] = useState(null)
  const [rejecting, setRejecting] = useState(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)
  const params = useMemo(() => ({ search: search.trim(), ...(visor ? { visor } : {}) }), [search, visor])
  const [list, loadMore] = usePagedList('/visor-contacts', params, version)
  const rows = list.rows
  const visors = list.data?.visors ?? []
  const addable = rows.filter(canAdd)

  const leaderOf = (r) => leaders.get(r.id) ?? (r.leaderCedula ? { cedula: r.leaderCedula, name: r.leaderName ?? r.leaderCedula } : null)

  function refresh(next) {
    setMarked(new Set())
    setVersion((v) => v + 1)
    api
      .get('/visor-contacts/count')
      .then((res) => onCountChange?.(res.data.pending ?? 0))
      .catch(() => {})
    setNotice(next)
  }

  function toggle(id) {
    setMarked((m) => {
      const next = new Set(m)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function add(list) {
    setBusy(true)
    setNotice(null)
    try {
      const total = { added: 0, results: [] }
      for (let i = 0; i < list.length; i += PART) {
        const items = list.slice(i, i + PART).map((r) => ({ id: r.id, leaderCedula: leaderOf(r)?.cedula }))
        const { data } = await api.post('/visor-contacts/add', { items })
        total.added += data.added
        total.results.push(...data.results)
      }
      refresh({ text: addResultText(total), error: total.results.some((r) => !r.ok) })
    } catch (err) {
      setNotice({ text: err.response?.data?.message || 'No se pudo agregar. Intenta de nuevo.', error: true })
    } finally {
      setBusy(false)
    }
  }

  async function reject(ids, reason, note) {
    setBusy(true)
    try {
      let rejected = 0
      for (let i = 0; i < ids.length; i += PART) {
        const { data } = await api.post('/visor-contacts/reject', { ids: ids.slice(i, i + PART), reason, note })
        rejected += data.rejected
      }
      setRejecting(null)
      refresh({
        text: `Listo: ${rejected === 1 ? '1 no se agregó' : `${rejected.toLocaleString('es-CO')} no se agregaron`}. Siguen en la libreta del Visor, con el motivo.`,
      })
    } catch (err) {
      setNotice({ text: err.response?.data?.message || 'No se pudo guardar. Intenta de nuevo.', error: true })
    } finally {
      setBusy(false)
    }
  }

  const markedRows = rows.filter((r) => marked.has(r.id))

  return (
    <div className="min-w-0 space-y-5 pb-28 sm:pb-6 [overflow-wrap:anywhere]">
      <div>
        <h2 className="font-display text-[28px] sm:text-[34px] leading-tight font-bold tracking-title text-ink">Del Visor: por agregar</h2>
        <p className="text-[15px] text-ink-2 mt-1 max-w-3xl">
          Personas que el Visor conoció y quiere en la campaña. Revísalas como cualquier afiliado nuevo: entra solo lo que tú agregues.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por nombre, cédula o celular"
          aria-label="Buscar en Del Visor"
          className="flex-1 min-w-[220px] h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[15px] text-ink"
        />
        {visors.length > 1 && (
          <label className="flex items-center gap-2 text-[14px] text-ink">
            De:
            <select
              value={visor}
              onChange={(e) => setVisor(e.target.value)}
              className="h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[15px] text-ink"
            >
              <option value="">Todos los Visores</option>
              {visors.map((v) => (
                <option key={v.id} value={v.id}>
                  {titleCaseName(v.name || v.username)} · {v.pending}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="text-[14px] text-ink-2">{list.total.toLocaleString('es-CO')} por revisar</span>
      </div>

      {notice && (
        <p
          role="status"
          className={`rounded-card-sm px-4 py-2.5 text-[14px] ${notice.error ? 'bg-warn/15 text-ink' : 'bg-ok/10 text-ink'}`}
        >
          {notice.text}
        </p>
      )}

      {rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMarked(new Set(addable.map((r) => r.id)))}
            disabled={addable.length === 0 || busy}
            className="min-h-10 px-4 rounded-full bg-accent/10 text-accent text-[14px] font-semibold disabled:opacity-50"
          >
            Marcar los que se pueden agregar ({addable.length.toLocaleString('es-CO')})
          </button>
          {marked.size > 0 && (
            <button type="button" onClick={() => setMarked(new Set())} className="min-h-10 px-3 text-[14px] font-medium text-ink-2">
              Quitar marcas
            </button>
          )}
        </div>
      )}

      {list.error ? (
        <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink">{list.error}</p>
      ) : rows.length === 0 && !list.loading ? (
        <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink-2">
          {params.search ? 'Nadie coincide con esa búsqueda.' : 'No queda nada por revisar. Cuando el Visor mande a alguien, sale aquí.'}
        </p>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const leader = leaderOf(r)
            const ok = canAdd(r)
            return (
              <li
                key={r.id}
                data-testid="visor-contact"
                className={`bg-surface rounded-card shadow-card-sm p-4 ${marked.has(r.id) ? 'ring-2 ring-accent' : ''}`}
              >
                <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
                  <label className="pt-2.5 shrink-0">
                    <span className="sr-only">Marcar a {titleCaseName(contactName(r))}</span>
                    <input
                      type="checkbox"
                      checked={marked.has(r.id)}
                      disabled={!ok}
                      onChange={() => toggle(r.id)}
                      className="w-5 h-5 accent-purple-600"
                    />
                  </label>
                  <div className="flex-1 min-w-[230px] flex items-start gap-3">
                    {r.photoUrl ? (
                      <a href={r.photoUrl} target="_blank" rel="noreferrer" className="shrink-0">
                        <ContactFace url={r.thumbUrl} initials={initials(r)} label={`Foto de ${contactName(r)} con el Visor`} />
                      </a>
                    ) : (
                      <ContactFace initials={initials(r)} label={contactName(r)} />
                    )}
                    <span className="min-w-0">
                      <span className="block text-[16px] font-semibold text-ink">{titleCaseName(contactName(r))}</span>
                      <span className="block text-[13px] text-ink-2">
                        CC {r.cedula}
                        {r.phone ? ` · ${r.phone}` : ''} ·{' '}
                        {r.sentByName
                          ? `lo mandó ${titleCaseName(r.sentByName)}, auxiliar de ${titleCaseName(r.visorName)}`
                          : `lo mandó ${titleCaseName(r.visorName)}`}{' '}
                        {shortDate(r.sentAt) === 'hoy' ? 'hoy' : `el ${shortDate(r.sentAt)}`}
                      </span>
                      {(r.note || r.place) && (
                        <span className="block mt-1 text-[14px] text-ink">
                          {[r.place ? `Lo conoció en ${r.place}` : null, r.note].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="w-full sm:w-auto sm:min-w-[220px]">
                    <span className="block text-[12px] text-ink-2">Queda con el líder</span>
                    <button
                      type="button"
                      onClick={() => setChoosing(r)}
                      disabled={!ok}
                      className="mt-0.5 min-h-10 w-full sm:w-auto px-3 rounded-card-sm border border-hairline text-left text-[14px] text-ink disabled:opacity-60"
                    >
                      {leader ? titleCaseName(leader.name) : 'Escoger líder'} <span className="text-accent font-semibold">· Cambiar</span>
                    </button>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {reviewChips(r).map((c) => (
                    <ContactBadge key={c.text} badge={c} />
                  ))}
                </div>
                <div className="mt-3 flex gap-2">
                  {ok && (
                    <button
                      type="button"
                      disabled={busy || !leader}
                      onClick={() => add([r])}
                      className="flex-1 sm:flex-none h-11 px-5 rounded-full bg-accent text-white text-[14px] font-semibold disabled:opacity-50"
                    >
                      Agregar
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setRejecting({ ids: [r.id], who: contactName(r), suggest: ok ? null : 'ya_esta' })}
                    className="flex-1 sm:flex-none h-11 px-5 rounded-full border border-hairline text-[14px] font-semibold text-ink disabled:opacity-50"
                  >
                    {ok ? 'No agregar…' : 'Cerrar: ya está'}
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {rows.length < list.total && (
        <button
          type="button"
          onClick={loadMore}
          disabled={list.loading}
          className="w-full h-11 rounded-full text-[15px] font-medium text-accent hover:bg-field disabled:opacity-50"
        >
          {list.loading ? 'Cargando…' : `Ver más (${(list.total - rows.length).toLocaleString('es-CO')})`}
        </button>
      )}

      {marked.size > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-surface border-t border-hairline px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] lg:left-auto lg:right-6 lg:bottom-6 lg:rounded-card lg:shadow-card-sm lg:border">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex-1 text-[14px] font-semibold text-ink">
              {marked.size.toLocaleString('es-CO')} {marked.size === 1 ? 'marcado' : 'marcados'}
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => setRejecting({ ids: [...marked], who: null })}
              className="min-h-11 px-4 rounded-full border border-hairline text-[14px] font-semibold text-ink disabled:opacity-50"
            >
              No agregar…
            </button>
            <button
              type="button"
              disabled={busy || markedRows.some((r) => !leaderOf(r))}
              onClick={() => add(markedRows)}
              className="min-h-11 px-4 rounded-full bg-accent text-white text-[14px] font-semibold disabled:opacity-50"
            >
              {busy ? 'Agregando…' : `Agregar (${marked.size.toLocaleString('es-CO')})`}
            </button>
          </div>
        </div>
      )}

      {choosing && (
        <Sheet title={`¿Con qué líder queda ${contactName(choosing)}?`} onClose={() => setChoosing(null)}>
          <NotebookPersonSearch
            kind="leader"
            label="Buscar líder"
            placeholder="Nombre o cédula del líder"
            actionLabel="Escoger"
            pickPath="/notebook-admin/pick"
            autoFocus
            onPick={(l) => {
              setLeaders((m) => new Map(m).set(choosing.id, { cedula: l.cedula, name: l.name }))
              setChoosing(null)
            }}
          />
        </Sheet>
      )}

      {rejecting && <RejectSheet target={rejecting} busy={busy} onClose={() => setRejecting(null)} onReject={reject} />}
    </div>
  )
}

// «No agregar»: el motivo (lo ve el Visor en su contacto)
function RejectSheet({ target, busy, onClose, onReject }) {
  const [reason, setReason] = useState(target.suggest ?? '')
  const [note, setNote] = useState('')
  const many = target.ids.length > 1
  return (
    <Sheet
      title={many ? `¿No agregar a ${target.ids.length.toLocaleString('es-CO')}?` : `¿No agregar a ${target.who}?`}
      subtitle="Siguen en la libreta del Visor, con el motivo que escojas."
      onClose={onClose}
    >
      <div role="radiogroup" aria-label="Motivo" className="space-y-1">
        {REJECT_OPTIONS.map(([value, label]) => (
          <label key={value} className="flex items-center gap-3 py-1.5 text-[15px] text-ink">
            <input
              type="radio"
              name="motivo"
              checked={reason === value}
              onChange={() => setReason(value)}
              className="w-5 h-5 accent-purple-600"
            />
            {label}
          </label>
        ))}
      </div>
      <label className="block mt-3">
        <span className="block text-[14px] font-medium text-ink mb-1">Nota {reason === 'otro' ? '' : '(opcional)'}</span>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          className="w-full h-11 rounded-card-sm border border-hairline bg-field px-3 text-[16px] text-ink"
        />
      </label>
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={onClose}
          className="flex-1 h-12 rounded-full border border-hairline text-[15px] font-medium text-ink"
        >
          Cancelar
        </button>
        <button
          type="button"
          disabled={busy || !reason || (reason === 'otro' && !note.trim())}
          onClick={() => onReject(target.ids, reason, note.trim() || null)}
          className="flex-1 h-12 rounded-full bg-ink text-white text-[15px] font-semibold disabled:opacity-50"
        >
          No agregar
        </button>
      </div>
    </Sheet>
  )
}
