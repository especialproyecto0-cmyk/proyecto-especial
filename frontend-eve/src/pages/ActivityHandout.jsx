import { useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import usePagedList from '../hooks/usePagedList.js'
import useConfirm from '../hooks/useConfirm.jsx'
import Sheet from './Sheet.jsx'
import PhotoViewer from './PhotoViewer.jsx'
import RemoveDeliverySheet from './RemoveDeliverySheet.jsx'
import { PhotoSources } from './PersonPhotoPicker.jsx'
import { usePersonDetail } from '../hooks/personDetailContext.js'
import { showError, showInfo } from '../utils/notice.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { preparePhoto, sendPrepared } from '../utils/photoUpload.js'
import { HANDOUT_CHIPS, countText, deliveryCaption, newMark, progressText, registeredByText, whenText } from '../utils/activities.js'

// Campo › Actividades › una actividad para coordinadores (docs/contexto.md, punto 87): cómo va y
// «Repartir». El Admin escoge, coordinador por coordinador o varios a la vez, qué pedagoga se la
// registra (no toca Pedagogía › Asignaciones) y la registra él mismo desde la oficina con «Registrar».
// El Supervisor y el Visor solo miran.

const card = 'rounded-card bg-surface shadow-card-sm'
const CHOOSE = '?'
const button = 'h-11 px-4 rounded-card-sm text-[14px] font-semibold disabled:opacity-50'
const secondary = `${button} border border-hairline bg-surface text-ink hover:bg-field`
const primary = `${button} bg-accent text-white hover:bg-accent-hover`

function Tile({ label, value, note }) {
  return (
    <div className={`${card} px-4 py-3`}>
      <p className="text-[13px] text-ink-2">{label}</p>
      <p className="font-display text-[22px] font-bold tracking-title text-ink leading-tight">{value}</p>
      {note && <p className="text-[12px] text-ink-2">{note}</p>}
    </div>
  )
}

export default function CoordinatorActivityBody({ a, canEdit, version, onSummary }) {
  const s = a.summary
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Tile label="Registradas" value={progressText(s.delivered, s.total)} note={`${s.pct} % de los coordinadores`} />
        <Tile label="Faltan" value={s.missing.toLocaleString('es-CO')} note={s.missing > 0 ? 'sin foto todavía' : '¡Todos la tienen!'} />
        <Tile
          label="Ellos mismos"
          value={s.bySelf.toLocaleString('es-CO')}
          note={a.self ? 'desde su usuario' : 'apagado en esta actividad'}
        />
        <Tile label="Pedagogos" value={s.byPedagogos.toLocaleString('es-CO')} note={countText(s.pedagogos, 'pedagogo', 'pedagogos')} />
        <Tile label="En la oficina" value={s.byOffice.toLocaleString('es-CO')} note="con «Registrar»" />
      </div>
      {s.former > 0 && (
        <p className="rounded-card-sm bg-field px-3 py-2 text-[13px] text-ink">
          {s.former === 1 ? '1 registro es' : `${s.former} registros son`} de personas que ya no son coordinadores de esta actividad (se
          eliminaron o se quitaron de la lista): quedan en el Excel y en su ficha.
        </p>
      )}
      <HandoutSection a={a} canEdit={canEdit} version={version} onSummary={onSummary} />
    </div>
  )
}

function HandoutSection({ a, canEdit, version, onSummary }) {
  const s = a.summary
  const [filters, setFilters] = useState({ state: 'all', group: '', search: '' })
  const [reload, setReload] = useState(0)
  const params = { state: filters.state, group: filters.group || undefined, search: filters.search || undefined }
  const [state, more, drop] = usePagedList(`/activities/${a.id}/handout`, params, `${version}-${reload}`, { pageSize: 50 })
  // Lo que se cambió aquí sin volver a pedir la lista (así no se pierden las páginas que ya se vieron)
  const [changed, setChanged] = useState({})
  const [picked, setPicked] = useState(() => new Set())
  const [pedagogos, setPedagogos] = useState(null)
  const [groups, setGroups] = useState([])
  // «Que se la registre:» empieza sin escoger (un clic sin mirar no le quita la pedagoga a nadie)
  const [bulkPedagogo, setBulkPedagogo] = useState(CHOOSE)
  const [busy, setBusy] = useState(false)
  const [viewer, setViewer] = useState(null)
  const [registering, setRegistering] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [confirm, confirmDialog] = useConfirm()
  const { openPerson } = usePersonDetail() ?? {}
  const canRegister = canEdit && a.open

  useEffect(() => {
    api
      .get('/groups')
      .then((r) => setGroups(r.data ?? []))
      .catch(() => setGroups([]))
  }, [])
  useEffect(() => {
    if (!canEdit) return
    api
      .get('/activities/pedagogos')
      .then((r) =>
        setPedagogos(
          (r.data ?? [])
            .filter((p) => !p.suspended && p.cedula)
            .map((p) => ({ cedula: p.cedula, name: titleCaseName(p.name ?? '') || 'Sin nombre' }))
            .sort((x, y) => x.name.localeCompare(y.name, 'es')),
        ),
      )
      .catch(() => setPedagogos([]))
  }, [canEdit])

  const setFilter = (patch) => {
    setFilters((f) => ({ ...f, ...patch }))
    setPicked(new Set())
  }
  const rows = useMemo(() => state.rows.map((r) => (changed[r.cedula] ? { ...r, ...changed[r.cedula] } : r)), [state.rows, changed])
  const pedagogoName = (cedula) => pedagogos?.find((p) => p.cedula === cedula)?.name ?? null
  const allPicked = rows.length > 0 && rows.every((r) => picked.has(r.cedula))
  const photos = rows.filter((r) => r.delivery?.photoUrl)

  async function assign(cedulas, pedagogo) {
    setBusy(true)
    try {
      const res = await api.patch(`/activities/${a.id}/handout`, { coordinators: cedulas, pedagogo: pedagogo || null })
      const name = pedagogo ? (pedagogoName(pedagogo) ?? res.data.pedagogoName) : null
      setChanged((c) => {
        const next = { ...c }
        for (const cedula of cedulas) next[cedula] = { pedagogoCedula: pedagogo || null, pedagogoName: name }
        return next
      })
      onSummary()
      return { ...res.data, name }
    } catch (err) {
      showError('No se pudo repartir', err)
      return null
    } finally {
      setBusy(false)
    }
  }

  async function applyToPicked() {
    const list = [...picked]
    if (list.length === 0 || bulkPedagogo === CHOOSE) return
    const out = await assign(list, bulkPedagogo)
    if (!out) return
    setPicked(new Set())
    setBulkPedagogo(CHOOSE)
    showInfo(
      bulkPedagogo
        ? `Listo: ${countText(out.changed, 'coordinador queda', 'coordinadores quedan')} con ${out.name ?? 'la pedagoga'}.`
        : `Listo: ${countText(out.changed, 'coordinador queda', 'coordinadores quedan')} sin pedagoga.`,
      out.skipped > 0 ? `${countText(out.skipped, 'ya no estaba', 'ya no estaban')} en esta actividad y no se tocaron.` : '',
    )
  }

  async function fromPedagogy() {
    const ok = await confirm({
      title: '¿Traer lo de Pedagogía › Asignaciones?',
      message:
        'A cada coordinador que todavía no tiene pedagoga en esta actividad le pone la que lo tiene asignado en Pedagogía. Los que ya tienen una no se tocan, y después puedes cambiar a cualquiera. Pedagogía › Asignaciones no cambia.',
      confirmLabel: 'Traer',
    })
    if (!ok) return
    try {
      const r = await api.post(`/activities/${a.id}/handout/from-pedagogy`)
      setChanged({})
      setPicked(new Set())
      setReload((n) => n + 1)
      onSummary()
      if (r.data.filled > 0)
        showInfo(`Listo: ${countText(r.data.filled, 'coordinador quedó', 'coordinadores quedaron')} con su pedagoga de Pedagogía.`)
      else showInfo('No había nada que traer', 'Los coordinadores sin pedagoga tampoco tienen una en Pedagogía › Asignaciones.')
    } catch (err) {
      showError('No se pudo traer lo de Pedagogía', err)
    }
  }

  function togglePick(cedula, on) {
    setPicked((prev) => {
      const next = new Set(prev)
      if (on) next.add(cedula)
      else next.delete(cedula)
      return next
    })
  }

  const counts = { total: s.total, unassigned: s.unassigned, missing: s.missing, delivered: s.delivered }
  return (
    <section aria-label="Repartir" className={`${card} py-4 space-y-3`}>
      {confirmDialog}
      <div className="px-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex-1 min-w-[260px]">
          <h3 className="text-[17px] font-semibold text-ink">
            {canEdit ? 'Repartir: quién se la registra a cada coordinador' : 'Cada coordinador'}
          </h3>
          <p className="text-[13px] text-ink-2 mt-0.5">
            {canEdit
              ? `Escoge la pedagoga que quieras para cada uno; no cambia nada en Pedagogía › Asignaciones.${a.self ? ' Él mismo también la puede registrar' : ''}${a.self ? ', y tú' : ' Tú también puedes'}, con «Registrar». Cuenta la primera.`
              : 'Qué pedagoga se la registra a cada uno y cómo va.'}
          </p>
        </div>
        {canEdit && (
          <button type="button" onClick={fromPedagogy} className={`${button} bg-accent/10 text-accent hover:bg-accent/15`}>
            Traer lo de Pedagogía › Asignaciones
          </button>
        )}
      </div>

      <div className="px-4 flex flex-wrap items-end gap-3">
        <input
          type="search"
          value={filters.search}
          onChange={(e) => setFilter({ search: e.target.value })}
          placeholder="Buscar coordinador o cédula"
          aria-label="Buscar coordinador o cédula"
          className="h-10 w-full sm:w-72 rounded-card-sm border border-hairline bg-surface px-3 text-[14px]"
        />
        {groups.length > 0 && (
          <label className="text-[13px] text-ink-2">
            Grupo
            <select
              value={filters.group}
              onChange={(e) => setFilter({ group: e.target.value })}
              className="mt-1 block h-10 rounded-card-sm border border-hairline bg-surface px-2 text-[14px] text-ink"
            >
              <option value="">Todos</option>
              {groups.map((g) => (
                <option key={g.code} value={g.code}>
                  {titleCaseName(g.name ?? '') || g.code}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="px-4 flex flex-wrap gap-2" role="group" aria-label="Cuáles ver">
        {HANDOUT_CHIPS.map(([id, label, key]) => (
          <button
            key={id}
            type="button"
            aria-pressed={filters.state === id}
            onClick={() => setFilter({ state: id })}
            className={`h-10 px-4 rounded-full border text-[14px] ${filters.state === id ? 'bg-ink text-white border-ink font-semibold' : 'bg-surface border-hairline text-ink'}`}
          >
            {label} {Number(counts[key] ?? 0).toLocaleString('es-CO')}
          </button>
        ))}
      </div>

      {canEdit &&
        (picked.size > 0 ? (
          <div
            role="region"
            aria-label="Cambiar los escogidos"
            className="mx-4 rounded-card-sm bg-ink text-white px-3 py-2.5 flex flex-wrap items-center gap-2"
          >
            <strong className="text-[15px] font-semibold">{picked.size === 1 ? '1 escogido' : `${picked.size} escogidos`}</strong>
            <label className="flex items-center gap-2 text-[14px] text-white/80">
              Que se la registre:
              <select
                value={bulkPedagogo}
                onChange={(e) => setBulkPedagogo(e.target.value)}
                aria-label="Pedagoga para los escogidos"
                className="h-10 rounded-card-sm bg-surface px-2 text-[14px] text-ink"
              >
                <option value={CHOOSE} disabled>
                  Escoge la pedagoga…
                </option>
                {(pedagogos ?? []).map((p) => (
                  <option key={p.cedula} value={p.cedula}>
                    {p.name}
                  </option>
                ))}
                <option value="">Ninguna (quitarles la pedagoga)</option>
              </select>
            </label>
            <button type="button" onClick={applyToPicked} disabled={busy || bulkPedagogo === CHOOSE} className={`${primary} h-10`}>
              {busy ? 'Guardando…' : 'Aplicar'}
            </button>
            <button type="button" onClick={() => setPicked(new Set())} className="h-10 px-2 text-[14px] underline ml-auto">
              Quitar la selección
            </button>
          </div>
        ) : (
          rows.length > 1 && (
            <p className="px-4 text-[13px] text-ink-2">Marca varios (o todos los de la lista) para darles la misma pedagoga de una vez.</p>
          )
        ))}

      <p className="px-4 text-[13px] text-ink-2">
        {state.loading && state.rows.length === 0
          ? 'Cargando…'
          : `${countText(state.total, 'coordinador', 'coordinadores')}${filters.state !== 'all' || filters.group || filters.search ? ' con estos filtros' : ''}.`}
      </p>
      {state.error && <p className="px-4 text-[14px] text-bad">{state.error}</p>}

      {rows.length > 0 && (
        <ul className="border-t border-hairline divide-y divide-hairline">
          {canEdit && rows.length > 1 && (
            <li className="px-4 py-2 bg-field/60">
              <label className="inline-flex items-center gap-3 min-h-[36px] text-[13px] font-semibold text-ink-2">
                <input
                  type="checkbox"
                  checked={allPicked}
                  onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((r) => r.cedula)) : new Set())}
                  className="w-5 h-5"
                />
                Escoger los {rows.length.toLocaleString('es-CO')} de la lista
              </label>
            </li>
          )}
          {rows.map((r) => (
            <HandoutRow
              key={r.cedula}
              r={r}
              canEdit={canEdit}
              canRegister={canRegister}
              busy={busy}
              pedagogos={pedagogos}
              picked={picked.has(r.cedula)}
              onPick={(on) => togglePick(r.cedula, on)}
              onPedagogo={(cedula) => assign([r.cedula], cedula)}
              onOpen={() => openPerson?.(r.cedula)}
              onPhoto={() => setViewer(photos.findIndex((p) => p.cedula === r.cedula))}
              onRegister={() => setRegistering(r)}
              onRemove={() => setRemoving(r)}
            />
          ))}
        </ul>
      )}
      {!state.loading && rows.length === 0 && !state.error && (
        <p className="px-4 text-[14px] text-ink-2">
          {filters.search || filters.group
            ? 'Ninguno con estos filtros.'
            : filters.state === 'unassigned'
              ? 'Todos tienen pedagoga.'
              : filters.state === 'missing'
                ? '¡Listo! Ya la tienen todos.'
                : filters.state === 'delivered'
                  ? 'Todavía no hay registradas.'
                  : 'Esta actividad no tiene coordinadores.'}
        </p>
      )}
      {state.total > state.rows.length && (
        <div className="px-4">
          <button type="button" onClick={more} disabled={state.loading} className={`${secondary} w-full text-accent`}>
            {state.loading ? 'Cargando…' : `Ver 50 más (faltan ${(state.total - state.rows.length).toLocaleString('es-CO')})`}
          </button>
        </div>
      )}

      {viewer !== null && viewer >= 0 && (
        <PhotoViewer
          photos={photos.map((p) => ({
            url: p.delivery.photoUrl,
            caption: `${titleCaseName(p.name ?? '')} · ${deliveryCaption({ activityName: a.name, byName: p.delivery.byName, byRole: p.delivery.byRole, at: p.delivery.at, target: 'coordinators' })}`,
          }))}
          index={viewer}
          onIndex={setViewer}
          onClose={() => setViewer(null)}
        />
      )}
      {registering && (
        <OfficeRegisterSheet
          a={a}
          row={registering}
          onClose={() => setRegistering(null)}
          onSaved={() => {
            showInfo(`Listo: quedó registrada la de ${titleCaseName(registering.name ?? '') || 'el coordinador'}.`)
            setRegistering(null)
            setReload((n) => n + 1)
            onSummary()
          }}
        />
      )}
      {removing && (
        <RemoveDeliverySheet
          a={a}
          row={{
            id: removing.delivery.id,
            leaderName: removing.name,
            deliveredByName: removing.delivery.byName,
            deliveredByRole: removing.delivery.byRole,
            deliveredAt: removing.delivery.at,
          }}
          onClose={() => setRemoving(null)}
          onRemoved={() => {
            setChanged((c) => ({ ...c, [removing.cedula]: { ...(c[removing.cedula] ?? {}), delivery: null } }))
            if (filters.state === 'delivered') drop((x) => x.cedula === removing.cedula)
            showInfo(`Se borró el registro de ${titleCaseName(removing.name ?? '')}: vuelve a «Faltan».`)
            setRemoving(null)
            onSummary()
          }}
        />
      )}
    </section>
  )
}

function HandoutRow({ r, canEdit, canRegister, busy, pedagogos, picked, onPick, onPedagogo, onOpen, onPhoto, onRegister, onRemove }) {
  const name = titleCaseName(r.name ?? '') || 'Sin nombre'
  const d = r.delivery
  // Una pedagoga que ya no sale en la lista (suspendida o sin cuenta): se ve igual en su fila
  const missingOption = r.pedagogoCedula && pedagogos && !pedagogos.some((p) => p.cedula === r.pedagogoCedula)
  return (
    <li
      className={`px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2 md:grid ${canEdit ? 'md:grid-cols-[1.25rem_minmax(150px,1fr)_220px_minmax(220px,1.3fr)_6.5rem]' : 'md:grid-cols-[minmax(150px,1fr)_220px_minmax(220px,1.3fr)_6.5rem]'} ${picked ? 'bg-accent/5' : ''}`}
    >
      {canEdit && (
        <input
          type="checkbox"
          checked={picked}
          onChange={(e) => onPick(e.target.checked)}
          aria-label={`Escoger a ${name}`}
          className="w-5 h-5"
        />
      )}
      <div className="flex-1 min-w-[180px] md:min-w-0">
        <button type="button" onClick={onOpen} className="block text-[15px] font-semibold text-ink hover:text-accent text-left">
          {name}
        </button>
        <span className="block text-[12px] text-ink-2">{r.groupName ? `Grupo ${titleCaseName(r.groupName)}` : 'Sin grupo'}</span>
      </div>
      <div className="min-w-[200px] md:min-w-0">
        {canEdit ? (
          <select
            value={r.pedagogoCedula ?? ''}
            onChange={(e) => onPedagogo(e.target.value)}
            disabled={busy || !pedagogos}
            aria-label={`Pedagoga que le registra la actividad a ${name}`}
            className={`h-10 w-full rounded-card-sm border px-2 text-[14px] ${r.pedagogoCedula ? 'border-hairline bg-surface text-ink' : 'border-hairline bg-field text-ink-2'}`}
          >
            <option value="">Ninguna</option>
            {missingOption && <option value={r.pedagogoCedula}>{titleCaseName(r.pedagogoName ?? '') || 'Otra pedagoga'}</option>}
            {(pedagogos ?? []).map((p) => (
              <option key={p.cedula} value={p.cedula}>
                {p.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-[14px] text-ink">{r.pedagogoName ? titleCaseName(r.pedagogoName) : 'Sin pedagoga'}</span>
        )}
      </div>
      <div className="min-w-[220px] md:min-w-0 flex items-center gap-2.5">
        {d ? (
          <>
            <button
              type="button"
              onClick={onPhoto}
              disabled={!d.photoUrl}
              aria-label={`Ver grande la foto de ${name}`}
              className="w-11 h-11 shrink-0 rounded-card-sm overflow-hidden bg-field"
            >
              {d.thumbUrl ? <img src={d.thumbUrl} alt="" loading="lazy" className="w-full h-full object-cover" /> : null}
            </button>
            <span>
              <span className="block text-[13px] font-semibold text-ok">Registrada</span>
              <span className="block text-[12px] text-ink-2">
                {registeredByText(d.byName, d.byRole)} · {whenText(d.at)}
              </span>
            </span>
          </>
        ) : (
          <span className="text-[12px] font-semibold text-warn bg-amber-50 rounded-badge px-2 py-0.5">Falta</span>
        )}
      </div>
      <div className="flex gap-2 ml-auto md:ml-0 md:justify-end">
        {!d && canRegister && (
          <button type="button" onClick={onRegister} className={`${secondary} h-10`}>
            Registrar
          </button>
        )}
        {d && canEdit && (
          <button type="button" onClick={onRemove} className="h-10 px-2 text-[13px] font-semibold text-bad hover:underline">
            Borrar
          </button>
        )}
      </div>
    </li>
  )
}

// Una foto escogida, para verla antes de guardar
function Preview({ file, alt }) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    if (!file) return undefined
    const next = URL.createObjectURL(file)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- la dirección existe solo mientras se ve la foto
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])
  if (!url) return null
  return <img src={url} alt={alt} className="w-full max-h-72 object-contain rounded-card-sm bg-field" />
}

// «Registrar» desde la oficina: la foto del coordinador con lo que recibió (por ejemplo, si lo recogió en la sede)
function OfficeRegisterSheet({ a, row, onClose, onSaved }) {
  const name = titleCaseName(row.name ?? '') || 'el coordinador'
  const [photo, setPhoto] = useState(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    if (!photo) return setError('Escoge la foto.')
    setBusy(true)
    setError('')
    try {
      const prepared = await preparePhoto(photo)
      const mark = newMark()
      const ticket = (await api.get(`/activities/${a.id}/office-ticket`, { params: { coordinator: row.cedula, mark } })).data
      await sendPrepared(ticket, prepared)
      await api.post(`/activities/${a.id}/office-deliveries`, {
        clientId: mark,
        leaderCedula: row.cedula,
        photoPath: ticket.key,
        note: note.trim(),
      })
      onSaved()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo guardar. Revisa la conexión e intenta de nuevo.')
      setBusy(false)
    }
  }

  return (
    <Sheet title="Registrar desde la oficina" subtitle={a.name} onClose={busy ? () => {} : onClose}>
      <div className="space-y-4">
        <div>
          <p className="text-[17px] font-semibold text-ink">{name}</p>
          {row.groupName && <p className="text-[13px] text-ink-2">Grupo {titleCaseName(row.groupName)}</p>}
        </div>
        <div className="space-y-2">
          <p className="text-[15px] font-semibold text-ink">Foto *</p>
          {photo && <Preview file={photo} alt={`Foto de ${name}`} />}
          <PhotoSources
            who={name}
            disabled={busy}
            onPick={(file) => {
              setPhoto(file)
              setError('')
            }}
          />
          <p className="text-[12px] text-ink-2">Que se vea el coordinador con lo que recibió.</p>
        </div>
        <label className="block text-[15px] font-semibold text-ink">
          Nota (si quieres)
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, 300))}
            rows={3}
            placeholder="Ej. Lo recogió en la sede"
            className="mt-1.5 w-full rounded-card-sm border border-hairline bg-surface px-3 py-2 text-[16px] font-normal"
          />
        </label>
        {error && (
          <p role="alert" className="text-[13px] text-bad">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={secondary}>
            Cancelar
          </button>
          <button type="button" onClick={save} disabled={busy} className={primary}>
            {busy ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </div>
    </Sheet>
  )
}
