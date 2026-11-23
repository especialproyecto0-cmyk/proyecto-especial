import { useCallback, useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { PhotoSources } from './PersonPhotoPicker.jsx'
import { FilterChips, ShowMoreButton } from './ListControls.jsx'
import useShowMore from '../hooks/useShowMore.js'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import { getKept } from '../utils/offlineData.js'
import { ownerOf } from '../utils/offlineQueue.js'
import { preparePhoto } from '../utils/photoUpload.js'
import { useWorksOffline } from '../utils/offlineScreen.js'
import { titleCaseName } from '../utils/homeSummary.js'
import {
  byText,
  chipCounts,
  deadlineText,
  filterLeaders,
  groupByCoordinator,
  leaderState,
  newMark,
  pct,
  progressText,
  whenText,
} from '../utils/activities.js'
import { dismissFailedOps, dropActivityOp, flushActivityOps, keepActivityOp, pendingActivityOps } from '../utils/activityQueue.js'

// «Actividades» en el celular del coordinador y del pedagogo de líderes (docs/contexto.md, punto
// 64): sus líderes de la actividad abierta, «Entregar» con la foto (cámara o galería) y una nota
// si quiere. Todo se guarda primero en el celular y se sube solo (ver utils/activityQueue.js):
// sin señal también se trabaja, con la última lista que se vio con señal.
// grouped: el pedagogo ve sus líderes por coordinador. emptyNote: una línea más cuando no hay ninguna abierta.
// onQueueChanged(n): cuántas esperan en el celular o no entraron sin leer el aviso (mientras tanto la pestaña sigue).
export default function FieldActivities({ user, activities, grouped = false, onCountsChanged, onQueueChanged, emptyNote = null }) {
  const owner = ownerOf(user)
  const [activityId, setActivityId] = useState(activities[0]?.id ?? null)
  const activity = activities.find((a) => a.id === activityId) ?? activities[0] ?? null
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  // Lo que hay en el celular: lo que espera subir y lo que no entró (con el porqué, hasta «Entendido»)
  const [queue, setQueue] = useState([])
  const pending = useMemo(() => queue.filter((o) => !o.failed), [queue])
  const failed = useMemo(() => queue.filter((o) => o.failed).map((op) => ({ op, message: op.failed })), [queue])
  const [chip, setChip] = useState('missing')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(null) // { mode: 'deliver' | 'view' | 'correct', row, op?, delivery? }
  const [notice, setNotice] = useState('')

  useWorksOffline('Sin conexión: lo que entregues queda guardado en el celular y se sube solo cuando vuelva la señal.')

  const load = useCallback(async () => {
    if (!activity) return
    try {
      const data = await getKept(() => api.get(`/activities/mine/${activity.id}/leaders`), `actividad-${activity.id}`, { owner })
      setList({ ...data, activityId: activity.id })
      setError('')
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo cargar la lista. Revisa la conexión e intenta de nuevo.')
      // Se cerró (o ya no es para él) mientras la tenía abierta: se vuelve a preguntar cuáles hay
      if ([400, 403, 404].includes(err.response?.status)) onCountsChanged?.()
    }
  }, [activity, owner, onCountsChanged])

  const refreshPending = useCallback(async () => {
    const ops = await pendingActivityOps(owner).catch(() => [])
    setQueue(ops)
    return ops.filter((o) => !o.failed)
  }, [owner])
  // Al de arriba: cuántas esperan en el celular o no entraron sin que se haya leído el aviso
  useEffect(() => {
    onQueueChanged?.(queue.length)
  }, [queue.length, onQueueChanged])

  const flush = useCallback(async () => {
    const ops = await refreshPending()
    if (ops.length === 0) return
    const out = await flushActivityOps(owner)
    await refreshPending()
    if (out.sent > 0 || out.failed.length > 0) {
      load()
      onCountsChanged?.()
    }
  }, [owner, refreshPending, load, onCountsChanged])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- la lista se pide al abrir y al cambiar de actividad
    load()
  }, [load])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- al abrir se sube lo que quedó en el celular
    flush()
    const online = () => {
      flush()
      load()
    }
    window.addEventListener('online', online)
    return () => window.removeEventListener('online', online)
  }, [flush, load])
  useVisibleInterval(flush, 30_000)

  const rows = useMemo(() => (list && list.activityId === activity?.id ? list.rows : []), [list, activity])
  const mineOps = useMemo(() => pending.filter((o) => o.activityId === activity?.id), [pending, activity])
  const pendingLeaders = useMemo(() => new Set(mineOps.map((o) => o.leaderCedula)), [mineOps])
  const counts = chipCounts(rows, pendingLeaders)
  const filtered = filterLeaders(rows, { chip, search }, pendingLeaders)
  const { visible, remaining, showMore } = useShowMore(filtered, `${activity?.id}|${chip}|${search}`)

  // Lo que espera en el celular y lo que no entró (también de una actividad que se cerró mientras tanto)
  const notices = (
    <>
      {pending.length > 0 && (
        <p role="status" className="rounded-card-sm bg-amber-50 text-amber-900 text-[13px] px-3 py-2">
          {pending.length === 1 ? '1 entrega quedó' : `${pending.length} entregas quedaron`} en el celular: se suben solas cuando haya
          señal.
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-card-sm bg-amber-50 text-amber-900 text-[13px] px-3 py-2">
          {notice}
        </p>
      )}
      {failed.length > 0 && (
        <div role="alert" className="rounded-card-sm bg-red-50 text-red-800 text-[13px] px-3 py-2 space-y-1">
          {failed.map(({ op, message }) => (
            <p key={op.id}>
              No entró la entrega de <strong>{titleCaseName(op.leaderName ?? '')}</strong>: {message}
            </p>
          ))}
          <button
            type="button"
            onClick={async () => {
              await dismissFailedOps(owner)
              await refreshPending()
            }}
            className="mt-1 h-9 px-3 rounded-full bg-surface border border-red-200 font-medium"
          >
            Entendido
          </button>
        </div>
      )}
    </>
  )

  // Sin ninguna abierta (se cerró mientras tanto): igual sube lo que quedó en el celular y dice qué no entró
  if (!activity)
    return (
      <div className="space-y-3">
        <section className="rounded-card bg-surface shadow-card-sm px-5 py-7 flex flex-col items-center text-center gap-2">
          <p className="text-[17px] font-semibold text-ink">No hay ninguna actividad abierta</p>
          <p className="text-[14px] text-ink-2">
            Cuando el admin abra una, te sale aquí con tus líderes. Puedes cerrar la app y volver más tarde.
          </p>
        </section>
        {notices}
        {emptyNote && <p className="text-[12px] text-center text-ink-2">{emptyNote}</p>}
      </div>
    )
  const loading = !list || list.activityId !== activity.id

  // Guardada en el celular: se sube enseguida si hay señal (si no, queda en «Por subir»)
  async function saved() {
    setOpen(null)
    await refreshPending()
    setNotice(navigator.onLine === false ? 'Sin señal: quedó guardada en el celular y se sube sola cuando vuelva.' : '')
    await flush()
  }

  const opFor = (row) => mineOps.find((o) => o.leaderCedula === row.cedula)

  return (
    <div className="space-y-3">
      <section aria-label="Actividad" className="rounded-card bg-surface shadow-card-sm p-4 space-y-2">
        {activities.length > 1 ? (
          <label className="block text-[12px] font-semibold text-ink-2">
            Actividad ({activities.length} abiertas)
            <select
              value={activity.id}
              onChange={(e) => {
                setActivityId(Number(e.target.value))
                setChip('missing')
                setSearch('')
              }}
              className="mt-1 w-full h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[16px] font-semibold text-ink"
            >
              {activities.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="text-[17px] font-semibold text-ink">{activity.name}</p>
        )}
        <p className="text-[13px] text-ink-2">{[activity.description, deadlineText(activity.deadline)].filter(Boolean).join(' · ')}</p>
        <div>
          <p className="text-[14px] text-ink">
            <strong className="font-semibold">{progressText(counts.delivered, counts.all || activity.total)}</strong> de tus líderes ya la
            tienen
          </p>
          <div className="mt-1.5 h-2 rounded-full bg-field overflow-hidden" aria-hidden="true">
            <div className="h-full rounded-full bg-accent" style={{ width: `${pct(counts.delivered, counts.all || activity.total)}%` }} />
          </div>
        </div>
      </section>

      {notices}

      <FilterChips
        options={[
          { id: 'missing', label: 'Faltan', count: counts.missing },
          { id: 'delivered', label: 'Entregadas', count: counts.delivered },
          { id: 'all', label: 'Todos', count: counts.all },
        ]}
        active={chip}
        onSelect={setChip}
      />
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Buscar líder por nombre, barrio o cédula…"
        aria-label="Buscar líder"
        className="w-full h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[16px]"
      />

      {error && <p className="rounded-card bg-surface shadow-card-sm p-4 text-[14px] text-bad">{error}</p>}
      {loading && !error ? (
        <p className="text-[14px] text-ink-2">Cargando…</p>
      ) : rows.length === 0 && !error ? (
        <p className="rounded-card bg-surface shadow-card-sm p-4 text-[14px] text-ink-2">No tienes líderes para esta actividad.</p>
      ) : filtered.length === 0 && !error ? (
        <p className="rounded-card bg-surface shadow-card-sm p-4 text-[14px] text-ink-2">
          {search
            ? 'Nadie coincide con lo que buscas.'
            : chip === 'missing'
              ? '¡Listo! Ya la tienen todos tus líderes.'
              : 'Todavía no hay entregadas.'}
        </p>
      ) : (
        <>
          {(grouped ? groupByCoordinator(visible) : [{ cedula: 'all', name: null, rows: visible }]).map((group) => (
            <div key={group.cedula ?? 'sin'} className="space-y-1.5">
              {grouped && (
                <p className="text-[12px] font-semibold uppercase tracking-wide text-accent">
                  {group.name ? titleCaseName(group.name) : 'Sin coordinador'}
                </p>
              )}
              <ul className="rounded-card bg-surface shadow-card-sm divide-y divide-hairline overflow-hidden">
                {group.rows.map((row) => (
                  <LeaderRow
                    key={row.cedula}
                    row={row}
                    state={leaderState(row, pendingLeaders)}
                    onDeliver={() => setOpen({ mode: 'deliver', row })}
                    onView={() => setOpen({ mode: 'view', row, op: opFor(row) })}
                  />
                ))}
              </ul>
            </div>
          ))}
          <ShowMoreButton remaining={remaining} onClick={showMore} />
          {list?.total > rows.length && (
            <p className="text-[12px] text-ink-2">
              Se muestran {rows.length.toLocaleString('es-CO')} de {list.total.toLocaleString('es-CO')}: busca por nombre para encontrar a
              los demás.
            </p>
          )}
        </>
      )}

      {open?.mode === 'deliver' && (
        <DeliverySheet activity={activity} row={open.row} owner={owner} initialOp={open.op} onClose={() => setOpen(null)} onSaved={saved} />
      )}
      {open?.mode === 'correct' && (
        <DeliverySheet
          activity={activity}
          row={open.row}
          owner={owner}
          delivery={open.delivery}
          onClose={() => setOpen(null)}
          onSaved={saved}
        />
      )}
      {open?.mode === 'view' && (
        <LeaderSheet
          activity={activity}
          row={open.row}
          op={open.op}
          state={leaderState(open.row, pendingLeaders)}
          onClose={() => setOpen(null)}
          onCorrect={(delivery) => setOpen({ mode: 'correct', row: open.row, delivery })}
          onEditPending={() => setOpen({ mode: 'deliver', row: open.row, op: open.op })}
          onDropPending={async () => {
            await dropActivityOp(open.op.id)
            setOpen(null)
            await refreshPending()
          }}
        />
      )}
    </div>
  )
}

function LeaderRow({ row, state, onDeliver, onView }) {
  const name = titleCaseName(row.name ?? '') || 'Sin nombre'
  const sub =
    state === 'pending'
      ? 'Guardada en el celular · se sube sola'
      : state === 'mine'
        ? `La entregaste tú · ${whenText(row.delivery.at)}`
        : state === 'other'
          ? `La entregó ${byText(row.delivery?.byName, row.delivery?.byRole)}`
          : row.neighborhood
            ? `Barrio ${titleCaseName(row.neighborhood)}`
            : ''
  return (
    <li className="min-h-[60px] flex items-center gap-2 pl-4 pr-3 py-2">
      <button type="button" onClick={state === 'missing' ? onDeliver : onView} className="flex-1 min-w-0 text-left">
        <span className={`block text-[15px] font-medium truncate ${state === 'missing' ? 'text-ink' : 'text-ink-2'}`}>{name}</span>
        {sub && <span className="block text-[12px] text-ink-2 truncate">{sub}</span>}
      </button>
      {state === 'missing' ? (
        <button
          type="button"
          onClick={onDeliver}
          className="h-11 px-4 rounded-card-sm bg-accent text-white text-[14px] font-semibold hover:bg-accent-hover"
        >
          Entregar
        </button>
      ) : state === 'pending' ? (
        <span className="shrink-0 text-[12px] font-semibold text-amber-800 bg-amber-50 rounded-badge px-2 py-1">Por subir</span>
      ) : (
        <span className="shrink-0 text-[12px] font-semibold text-ok bg-green-50 rounded-badge px-2 py-1">✓ Entregada</span>
      )}
    </li>
  )
}

// Una foto (archivo o la que quedó guardada en el celular) para verla antes de guardar
function BlobPreview({ blob, alt }) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    if (!blob) return undefined
    const next = URL.createObjectURL(blob)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- la dirección existe solo mientras se ve la foto
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [blob])
  if (!url) return null
  return <img src={url} alt={alt} className="w-full max-h-72 object-contain rounded-card-sm bg-field" />
}

// «Entregar» (nueva, o una que quedó en el celular sin subir) y «Cambiar la foto o la nota» (delivery: la que ya está en el servidor)
function DeliverySheet({ activity, row, owner, initialOp, delivery, onClose, onSaved }) {
  const correcting = !!delivery
  const name = titleCaseName(row.name ?? '')
  const [photo, setPhoto] = useState(initialOp?.photo?.photo ?? null)
  const [changedPhoto, setChangedPhoto] = useState(false)
  const [note, setNote] = useState(initialOp?.note ?? delivery?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    setError('')
    if (!correcting && !photo) return setError('Toma o escoge la foto de la entrega.')
    const noteChanged = correcting ? note.trim() !== (delivery.note ?? '') : true
    if (correcting && !changedPhoto && !noteChanged) return onClose()
    setBusy(true)
    try {
      const prepared = changedPhoto ? await preparePhoto(photo) : (initialOp?.photo ?? null)
      const op = {
        id: initialOp?.id ?? newMark(),
        owner,
        kind: correcting ? 'correct' : 'deliver',
        activityId: activity.id,
        leaderCedula: row.cedula,
        leaderName: row.name,
        deliveryId: delivery?.id,
        note: note.trim(),
        noteChanged,
        at: initialOp?.at ?? new Date().toISOString(),
        photo: prepared,
      }
      await keepActivityOp(op)
      onSaved(op)
    } catch (err) {
      setError(err?.message || 'No se pudo guardar en el celular. Intenta de nuevo.')
      setBusy(false)
    }
  }

  return (
    <Sheet title={correcting ? 'Cambiar la entrega' : 'Entregar'} subtitle={activity.name} onClose={busy ? () => {} : onClose}>
      <div className="space-y-4">
        <div>
          <p className="text-[17px] font-semibold text-ink">{name || 'Sin nombre'}</p>
          {row.neighborhood && <p className="text-[13px] text-ink-2">Barrio {titleCaseName(row.neighborhood)}</p>}
        </div>
        <div className="space-y-2">
          <p className="text-[15px] font-semibold text-ink">{correcting ? 'Foto nueva (si quieres cambiarla)' : 'Foto de la entrega *'}</p>
          {photo && <BlobPreview blob={photo} alt={`Foto de la entrega a ${name}`} />}
          {correcting && !photo && delivery?.photoUrl && (
            <img
              src={delivery.photoUrl}
              alt={`Foto de la entrega a ${name}`}
              className="w-full max-h-72 object-contain rounded-card-sm bg-field"
            />
          )}
          <PhotoSources
            who={name || 'el líder'}
            disabled={busy}
            onPick={(file) => {
              setPhoto(file)
              setChangedPhoto(true)
              setError('')
            }}
          />
          <p className="text-[12px] text-ink-2">Que se vea el líder recibiéndola.</p>
        </div>
        <label className="block text-[15px] font-semibold text-ink">
          Nota (si quieres)
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, 300))}
            rows={3}
            placeholder="Ej. La recibió la esposa"
            className="mt-1.5 w-full rounded-card-sm border border-hairline bg-surface px-3 py-2 text-[16px] font-normal"
          />
        </label>
        {error && (
          <p role="alert" className="text-[13px] text-bad">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="w-full h-12 rounded-card-sm bg-accent text-white text-[16px] font-semibold hover:bg-accent-hover disabled:opacity-60"
        >
          {busy ? 'Guardando…' : correcting ? 'Guardar el cambio' : 'Guardar entrega'}
        </button>
        <p className="text-[12px] text-center text-ink-2">Sin señal también se guarda: se sube sola cuando vuelva.</p>
      </div>
    </Sheet>
  )
}

// Un líder que ya la tiene (o que quedó por subir): la foto, quién y cuándo
function LeaderSheet({ activity, row, op, state, onClose, onCorrect, onEditPending, onDropPending }) {
  const name = titleCaseName(row.name ?? '') || 'Sin nombre'
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState('')
  const [confirmDrop, setConfirmDrop] = useState(false)

  useEffect(() => {
    if (state === 'pending') return undefined
    let alive = true
    api
      .get(`/activities/mine/${activity.id}/leaders/${encodeURIComponent(row.cedula)}`)
      .then((r) => alive && setDetail(r.data))
      .catch(() => alive && setError('La foto se ve cuando haya señal.'))
    return () => {
      alive = false
    }
  }, [activity.id, row.cedula, state])

  const d = detail?.delivery
  return (
    <Sheet title={name} subtitle={activity.name} onClose={onClose}>
      <div className="space-y-3">
        {state === 'pending' ? (
          <>
            <p role="status" className="rounded-card-sm bg-amber-50 text-amber-900 text-[14px] px-3 py-2">
              Guardada en el celular. Se sube sola cuando vuelva la señal.
            </p>
            {op?.photo?.photo && <BlobPreview blob={op.photo.photo} alt={`Foto de la entrega a ${name}`} />}
            {op?.note && <p className="text-[14px] text-ink">{op.note}</p>}
            {confirmDrop ? (
              <div className="rounded-card-sm border border-hairline p-3 space-y-2">
                <p className="text-[14px] text-ink">¿Quitar esta entrega del celular? Se borra la foto y {name} vuelve a «Faltan».</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDrop(false)}
                    className="flex-1 h-11 rounded-card-sm border border-hairline text-[15px]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={onDropPending}
                    className="flex-1 h-11 rounded-card-sm bg-bad text-white text-[15px] font-semibold"
                  >
                    Quitar
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onEditPending}
                  className="flex-1 h-11 rounded-card-sm border border-hairline text-accent text-[15px] font-semibold"
                >
                  Cambiar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDrop(true)}
                  className="flex-1 h-11 rounded-card-sm border border-hairline text-bad text-[15px]"
                >
                  Quitar
                </button>
              </div>
            )}
          </>
        ) : state === 'other' ? (
          <div role="status" className="rounded-card-sm bg-blue-50 px-3 py-3">
            <p className="text-[15px] font-semibold text-blue-950">
              Ya la entregó {byText(d?.byName ?? row.delivery?.byName, d?.byRole ?? row.delivery?.byRole)}
            </p>
            <p className="text-[13px] text-blue-900">{whenText(d?.at ?? row.delivery?.at)}</p>
            <p className="text-[13px] text-blue-900 mt-1">No tienes que hacer nada con este líder.</p>
          </div>
        ) : (
          <p role="status" className="rounded-card-sm bg-green-50 text-green-900 text-[14px] font-semibold px-3 py-2">
            ✓ Entregada por ti, {whenText(d?.at ?? row.delivery?.at)}
          </p>
        )}
        {state !== 'pending' &&
          (d?.photoUrl ? (
            <img
              src={d.photoUrl}
              alt={`Foto de la entrega a ${name}`}
              className="w-full max-h-80 object-contain rounded-card-sm bg-field"
            />
          ) : (
            <p className="text-[13px] text-ink-2">{error || 'Cargando la foto…'}</p>
          ))}
        {state === 'mine' && d?.note && (
          <div className="rounded-card-sm bg-field px-3 py-2">
            <p className="text-[12px] font-semibold text-ink-2">Tu nota</p>
            <p className="text-[15px] text-ink">{d.note}</p>
          </div>
        )}
        {state === 'mine' && (
          <>
            <button
              type="button"
              onClick={() => onCorrect(d ?? { id: row.delivery.id, note: row.delivery.note })}
              disabled={!d && !row.delivery}
              className="w-full h-12 rounded-card-sm border border-hairline text-accent text-[16px] font-semibold"
            >
              Cambiar la foto o la nota
            </button>
            <p className="text-[12px] text-center text-ink-2">Puedes cambiarla mientras la actividad esté abierta.</p>
          </>
        )}
        {state === 'other' && (
          <p className="text-[13px] text-ink-2">
            Cada líder recibe una sola por actividad. Si crees que hay un error, avísale al admin: él la puede borrar.
          </p>
        )}
      </div>
    </Sheet>
  )
}
