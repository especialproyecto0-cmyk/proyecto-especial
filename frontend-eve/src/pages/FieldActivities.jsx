import { useCallback, useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { PhotoSources } from './PersonPhotoPicker.jsx'
import { FilterChips, ShowMoreButton } from './ListControls.jsx'
import { SearchBox } from './assignmentsUi.jsx'
import { Card, NoticeBox, ProgressBar, StatusTag } from './FieldUi.jsx'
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
  fieldText,
  filterLeaders,
  groupByCoordinator,
  leaderState,
  newMark,
  pct,
  progressText,
  registeredByText,
  whenText,
} from '../utils/activities.js'
import { dismissFailedOps, dropActivityOp, flushActivityOps, keepActivityOp, pendingActivityOps } from '../utils/activityQueue.js'
import { useWords } from '../utils/words.js'

// «Actividades» en el celular del coordinador y del pedagogo de líderes (docs/contexto.md, punto
// 64): sus líderes de la actividad abierta, «Entregar» con la foto (cámara o galería) y una nota
// si quiere. Todo se guarda primero en el celular y se sube solo (ver utils/activityQueue.js):
// sin señal también se trabaja, con la última lista que se vio con señal.
// grouped: el pedagogo ve sus líderes por coordinador. emptyNote: una línea más cuando no hay ninguna abierta.
// onQueueChanged(n): cuántas esperan en el celular o no entraron sin leer el aviso (mientras tanto la pestaña sigue).
// Las actividades para coordinadores (punto 87, target 'coordinators'): al coordinador le salen arriba,
// «Para ti», con «Subir mi foto»; a la pedagoga, en la lista, con los coordinadores que le repartieron.
export default function FieldActivities({ user, activities, grouped = false, onCountsChanged, onQueueChanged, emptyNote = null }) {
  const owner = ownerOf(user)
  const isCoordinator = user?.role === 'coordinator'
  const forMe = useMemo(() => (isCoordinator ? activities.filter((a) => a.target === 'coordinators') : []), [activities, isCoordinator])
  const selectable = useMemo(() => (isCoordinator ? activities.filter((a) => a.target !== 'coordinators') : activities), [activities, isCoordinator])
  const [activityId, setActivityId] = useState(selectable[0]?.id ?? null)
  const activity = selectable.find((a) => a.id === activityId) ?? selectable[0] ?? null
  // Con las palabras neutras, «tus promotores» (punto 94, utils/words.js)
  const w = useWords()
  const t = fieldText(activity?.target)
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  // Lo que hay en el celular: lo que espera subir y lo que no entró (con el porqué, hasta «Entendido»)
  const [queue, setQueue] = useState([])
  const pending = useMemo(() => queue.filter((o) => !o.failed), [queue])
  const failed = useMemo(() => queue.filter((o) => o.failed).map((op) => ({ op, message: op.failed })), [queue])
  const [chip, setChip] = useState('missing')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(null) // { mode: 'deliver' | 'view' | 'correct', row, op?, delivery?, activity?, self? }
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

  // restart: al volver la señal, cortar la subida que quedó colgada y empezar otra (ver activityQueue.js)
  const flush = useCallback(async ({ restart = false } = {}) => {
    const ops = await refreshPending()
    if (ops.length === 0) return
    const out = await flushActivityOps(owner, { restart })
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
    // Volvió la señal: lo pendiente sube ya, aunque una subida haya quedado colgada cuando se fue
    const online = () => {
      flush({ restart: true })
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
        <NoticeBox tone="warn" icon="📶">
          {pending.length === 1 ? '1 entrega quedó' : `${pending.length} entregas quedaron`} en el celular: se suben solas cuando haya
          señal.
        </NoticeBox>
      )}
      {notice && (
        <NoticeBox tone="warn" icon="📶">
          {notice}
        </NoticeBox>
      )}
      {failed.length > 0 && (
        <NoticeBox tone="bad" role="alert">
          <div className="space-y-1">
            {failed.map(({ op, message }) => (
              <p key={op.id}>
                {op.self ? (
                  <>No entró tu foto de «{op.activityName ?? 'la actividad'}»: {message}</>
                ) : (
                  <>
                    No entró la entrega de <strong>{titleCaseName(op.leaderName ?? '')}</strong>: {message}
                  </>
                )}
              </p>
            ))}
          </div>
          <button
            type="button"
            onClick={async () => {
              await dismissFailedOps(owner)
              await refreshPending()
            }}
            className="mt-2 h-9 px-4 rounded-full bg-surface border border-hairline text-[14px] font-medium text-ink hover:bg-field"
          >
            Entendido
          </button>
        </NoticeBox>
      )}
    </>
  )

  // Guardada en el celular: se sube enseguida si hay señal (si no, queda en «Por subir»)
  async function saved() {
    setOpen(null)
    await refreshPending()
    setNotice(navigator.onLine === false ? 'Sin señal: quedó guardada en el celular y se sube sola cuando vuelva.' : '')
    await flush()
  }

  // Lo que se abre encima (entregar, ver o cambiar), de la actividad elegida o de una «Para ti»
  const sheets = open && (
    <>
      {open.mode === 'deliver' && (
        <DeliverySheet
          activity={open.activity ?? activity}
          row={open.row}
          owner={owner}
          self={open.self}
          initialOp={open.op}
          onClose={() => setOpen(null)}
          onSaved={saved}
        />
      )}
      {open.mode === 'correct' && (
        <DeliverySheet
          activity={open.activity ?? activity}
          row={open.row}
          owner={owner}
          self={open.self}
          delivery={open.delivery}
          onClose={() => setOpen(null)}
          onSaved={saved}
        />
      )}
      {open.mode === 'view' && (
        <LeaderSheet
          activity={open.activity ?? activity}
          row={open.row}
          op={open.op}
          self={open.self}
          state={open.state ?? leaderState(open.row, pendingLeaders)}
          onClose={() => setOpen(null)}
          onCorrect={(delivery) => setOpen({ ...open, mode: 'correct', delivery })}
          onEditPending={() => setOpen({ ...open, mode: 'deliver' })}
          onDropPending={async () => {
            await dropActivityOp(open.op.id)
            setOpen(null)
            await refreshPending()
          }}
        />
      )}
    </>
  )

  // «Para ti» (el coordinador, en las actividades para coordinadores): la suya, arriba
  const forMeSection = forMe.length > 0 && (
    <div className="space-y-2">
      <p className="px-1 text-[12px] font-semibold uppercase tracking-wide text-accent">Para ti</p>
      {forMe.map((a) => {
        const row = { cedula: a.me?.cedula ?? user?.personCedula, name: a.me?.name ?? null, delivery: a.delivery ?? null }
        const op = pending.find((o) => o.activityId === a.id && o.leaderCedula === row.cedula)
        const state = op ? (row.delivery && !row.delivery.byMe ? 'other' : 'pending') : !row.delivery ? 'missing' : row.delivery.byMe ? 'mine' : 'other'
        return (
          <ForMeCard
            key={a.id}
            a={a}
            state={state}
            onUpload={() => setOpen({ mode: 'deliver', row, activity: a, self: true })}
            onView={() => setOpen({ mode: 'view', row, op, activity: a, self: true, state })}
          />
        )
      })}
    </div>
  )

  // Sin ninguna abierta (se cerró mientras tanto): igual sube lo que quedó en el celular y dice qué no entró
  if (!activity)
    return (
      <div className="space-y-3">
        {forMeSection || (
          <Card className="px-5 py-7 text-center">
            <p className="text-[17px] font-semibold text-ink">No hay ninguna actividad abierta</p>
            <p className="text-[14px] text-ink-2 mt-1">
              Cuando el admin abra una, te sale aquí con tus {w.leader.many}. Puedes cerrar la app y volver más tarde.
            </p>
          </Card>
        )}
        {notices}
        {emptyNote && !forMeSection && <p className="text-[12px] text-center text-ink-2">{emptyNote}</p>}
        {sheets}
      </div>
    )
  const loading = !list || list.activityId !== activity.id
  const forCoordinators = activity.target === 'coordinators'

  const opFor = (row) => mineOps.find((o) => o.leaderCedula === row.cedula)

  return (
    <div className="space-y-3">
      {forMeSection}
      {forMeSection && <p className="px-1 pt-1 text-[12px] font-semibold uppercase tracking-wide text-ink-2">Para tus {w.leader.many}</p>}
      <Card label="Actividad" className="space-y-2">
        {selectable.length > 1 ? (
          <label className="block text-[12px] font-semibold text-ink-2">
            Actividad ({selectable.length} abiertas)
            <select
              value={activity.id}
              onChange={(e) => {
                setActivityId(Number(e.target.value))
                setChip('missing')
                setSearch('')
              }}
              className="mt-1 w-full h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[16px] font-semibold text-ink"
            >
              {selectable.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.target === 'coordinators' ? `${a.name} (para ${w.coordinator.many})` : a.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="text-[17px] font-semibold text-ink">{activity.name}</p>
        )}
        {forCoordinators && <StatusTag tone="blue">Para {w.coordinator.many}</StatusTag>}
        <p className="text-[13px] text-ink-2">{[activity.description, deadlineText(activity.deadline)].filter(Boolean).join(' · ')}</p>
        <div>
          <p className="text-[14px] text-ink">
            <strong className="font-semibold">{progressText(counts.delivered, counts.all || activity.total)}</strong> {t.progress}
          </p>
          <ProgressBar percent={pct(counts.delivered, counts.all || activity.total)} label={t.progressLabel} className="mt-1.5" />
        </div>
      </Card>

      {notices}

      <SearchBox value={search} onChange={setSearch} placeholder={t.search} />
      <FilterChips
        options={[
          { id: 'missing', label: 'Faltan', count: counts.missing },
          { id: 'delivered', label: t.chipDone, count: counts.delivered },
          { id: 'all', label: 'Todos', count: counts.all },
        ]}
        active={chip}
        onSelect={setChip}
      />

      {error && (
        <NoticeBox tone="bad" role="alert">
          {error}
        </NoticeBox>
      )}
      {loading && !error ? (
        <p role="status" className="text-[14px] text-ink-2">
          Cargando…
        </p>
      ) : rows.length === 0 && !error ? (
        <Card>
          <p className="text-[14px] text-ink-2">{t.none}</p>
        </Card>
      ) : filtered.length === 0 && !error ? (
        <p className="rounded-card bg-surface shadow-card-sm p-4 text-[14px] text-ink-2">
          {search ? 'Nadie coincide con lo que buscas.' : chip === 'missing' ? t.allDone : t.noneYet}
        </p>
      ) : (
        <>
          {(grouped && !forCoordinators ? groupByCoordinator(visible) : [{ cedula: 'all', name: null, rows: visible }]).map((group) => (
            <div key={group.cedula ?? 'sin'} className="space-y-1.5">
              {grouped && !forCoordinators && (
                <p className="px-1 text-[12px] font-semibold uppercase tracking-wide text-ink-2">
                  {group.name ? titleCaseName(group.name) : `Sin ${w.coordinator.one}`}
                </p>
              )}
              <ul className="rounded-card bg-surface shadow-card-sm divide-y divide-hairline overflow-hidden">
                {group.rows.map((row) => (
                  <LeaderRow
                    key={row.cedula}
                    row={row}
                    target={activity.target}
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
              Se muestran {rows.length.toLocaleString('es-CO')} de {list.total.toLocaleString('es-CO')}: {t.more}.
            </p>
          )}
        </>
      )}

      {sheets}
    </div>
  )
}

// «Para ti»: la actividad que recibe el mismo coordinador. state: 'missing' | 'pending' | 'mine' | 'other'
function ForMeCard({ a, state, onUpload, onView }) {
  const d = a.delivery
  return (
    <section
      aria-label={`Para ti: ${a.name}`}
      className={`rounded-card bg-surface p-4 space-y-2.5 ${state === 'missing' ? 'border-2 border-accent' : 'shadow-card-sm'}`}
    >
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <p className="text-[17px] font-semibold text-ink">{a.name}</p>
          <p className="text-[13px] text-ink-2">{[a.description, deadlineText(a.deadline)].filter(Boolean).join(' · ')}</p>
        </div>
        {state === 'pending' ? (
          <StatusTag tone="orange">Por subir</StatusTag>
        ) : state !== 'missing' ? (
          <StatusTag tone="green">✓ Registrada</StatusTag>
        ) : null}
      </div>
      {state === 'missing' && (
        <>
          <p className="text-[14px] text-ink">Cuando lo recibas, sube una foto tuya con lo que te entregaron.</p>
          <button
            type="button"
            onClick={onUpload}
            className="w-full h-12 rounded-full bg-accent text-white text-[16px] font-semibold hover:bg-accent-hover"
          >
            Subir mi foto
          </button>
        </>
      )}
      {state === 'pending' && <p className="text-[14px] text-ink">Tu foto quedó guardada en el celular: se sube sola cuando haya señal.</p>}
      {state === 'mine' && <p className="text-[14px] text-ink">La registraste tú · {whenText(d?.at)}</p>}
      {state === 'other' && (
        <>
          <p className="text-[14px] text-ink">
            Ya la registró {registeredByText(d?.byName, d?.byRole)} · {whenText(d?.at)}
          </p>
          <p className="text-[13px] text-ink-2">Si algo no está bien, avísale a la oficina.</p>
        </>
      )}
      {state !== 'missing' && (
        <button
          type="button"
          onClick={onView}
          className="w-full h-11 rounded-full border border-hairline text-accent text-[15px] font-semibold hover:bg-field"
        >
          {state === 'mine' ? 'Ver o cambiar la foto' : state === 'pending' ? 'Ver' : 'Ver la foto'}
        </button>
      )}
    </section>
  )
}

function LeaderRow({ row, target, state, onDeliver, onView }) {
  const t = fieldText(target)
  const coordinators = target === 'coordinators'
  const name = titleCaseName(row.name ?? '') || 'Sin nombre'
  const where = [
    coordinators && row.groupName ? `Grupo ${titleCaseName(row.groupName)}` : null,
    row.neighborhood ? `Barrio ${titleCaseName(row.neighborhood)}` : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const sub =
    state === 'pending'
      ? 'Guardada en el celular · se sube sola'
      : state === 'mine'
        ? `${t.mine} · ${whenText(row.delivery.at)}`
        : state === 'other'
          ? `${t.by} ${coordinators ? registeredByText(row.delivery?.byName, row.delivery?.byRole) : byText(row.delivery?.byName, row.delivery?.byRole)}`
          : where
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
          className="h-10 px-4 shrink-0 rounded-full bg-accent text-white text-[14px] font-semibold hover:bg-accent-hover"
        >
          {t.give}
        </button>
      ) : state === 'pending' ? (
        <StatusTag tone="orange">Por subir</StatusTag>
      ) : (
        <StatusTag tone="green">{t.given}</StatusTag>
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

// «Entregar» (nueva, o una que quedó en el celular sin subir) y «Cambiar la foto o la nota» (delivery: la que ya está en el servidor).
// self: el coordinador sube la suya («Para ti»)
function DeliverySheet({ activity, row, owner, self = false, initialOp, delivery, onClose, onSaved }) {
  const correcting = !!delivery
  const t = fieldText(activity.target)
  const name = titleCaseName(row.name ?? '')
  const [photo, setPhoto] = useState(initialOp?.photo?.photo ?? null)
  const [changedPhoto, setChangedPhoto] = useState(false)
  const [note, setNote] = useState(initialOp?.note ?? delivery?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    setError('')
    if (!correcting && !photo) return setError(self ? 'Toma o escoge tu foto.' : 'Toma o escoge la foto de la entrega.')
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
        // Para el aviso si no entra: «tu foto de …»
        self: self || undefined,
        activityName: activity.name,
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
    <Sheet
      title={correcting ? (self ? 'Cambiar mi foto' : activity.target === 'coordinators' ? 'Cambiar el registro' : 'Cambiar la entrega') : self ? 'Subir mi foto' : t.sheet}
      subtitle={activity.name}
      onClose={busy ? () => {} : onClose}
    >
      <div className="space-y-4">
        {self ? (
          activity.description && <p className="text-[14px] text-ink-2">{activity.description}</p>
        ) : (
          <div>
            <p className="text-[17px] font-semibold text-ink">{name || 'Sin nombre'}</p>
            {(row.groupName || row.neighborhood) && (
              <p className="text-[13px] text-ink-2">
                {[row.groupName ? `Grupo ${titleCaseName(row.groupName)}` : null, row.neighborhood ? `Barrio ${titleCaseName(row.neighborhood)}` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </div>
        )}
        <div className="space-y-2">
          <p className="text-[15px] font-semibold text-ink">{correcting ? 'Foto nueva (si quieres cambiarla)' : self ? 'Tu foto *' : t.photo}</p>
          {photo && <BlobPreview blob={photo} alt={`Foto de la entrega a ${name}`} />}
          {correcting && !photo && delivery?.photoUrl && (
            <img
              src={delivery.photoUrl}
              alt={`Foto de la entrega a ${name}`}
              className="w-full max-h-72 object-contain rounded-card-sm bg-field"
            />
          )}
          <PhotoSources
            who={self ? 'ti' : name || t.whom}
            selfie={self}
            disabled={busy}
            onPick={(file) => {
              setPhoto(file)
              setChangedPhoto(true)
              setError('')
            }}
          />
          <p className="text-[12px] text-ink-2">{self ? 'Tú con lo que recibiste. Que se te vea la cara.' : t.photoHint}</p>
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
          className="w-full h-12 rounded-full bg-accent text-white text-[16px] font-semibold hover:bg-accent-hover disabled:opacity-60"
        >
          {busy ? 'Guardando…' : correcting ? 'Guardar el cambio' : t.save}
        </button>
        <p className="text-[12px] text-center text-ink-2">Sin señal también se guarda: se sube sola cuando vuelva.</p>
      </div>
    </Sheet>
  )
}

// Un líder que ya la tiene (o que quedó por subir): la foto, quién y cuándo. self: la del mismo coordinador («Para ti»)
function LeaderSheet({ activity, row, op, self = false, state, onClose, onCorrect, onEditPending, onDropPending }) {
  const t = fieldText(activity.target)
  const coordinators = activity.target === 'coordinators'
  const name = self ? 'Tu foto' : titleCaseName(row.name ?? '') || 'Sin nombre'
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
            <NoticeBox tone="warn" icon="📶">
              Guardada en el celular. Se sube sola cuando vuelva la señal.
            </NoticeBox>
            {op?.photo?.photo && <BlobPreview blob={op.photo.photo} alt={self ? 'Tu foto' : `Foto de la entrega a ${name}`} />}
            {op?.note && <p className="text-[14px] text-ink">{op.note}</p>}
            {confirmDrop ? (
              <div className="rounded-card-sm border border-hairline p-3 space-y-2">
                <p className="text-[14px] text-ink">
                  {self ? '¿Quitar tu foto del celular? Se borra y puedes subir otra.' : `¿Quitar esta entrega del celular? Se borra la foto y ${titleCaseName(name)} vuelve a «Faltan».`}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDrop(false)}
                    className="flex-1 h-11 rounded-full border border-hairline text-[15px] text-ink hover:bg-field"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={onDropPending}
                    className="flex-1 h-11 rounded-full bg-bad text-white text-[15px] font-semibold hover:opacity-90"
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
                  className="flex-1 h-11 rounded-full border border-hairline text-accent text-[15px] font-semibold hover:bg-field"
                >
                  Cambiar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDrop(true)}
                  className="flex-1 h-11 rounded-full border border-hairline text-bad text-[15px] font-semibold hover:bg-field"
                >
                  Quitar
                </button>
              </div>
            )}
          </>
        ) : state === 'other' ? (
          <NoticeBox
            title={`${t.alreadyOther} ${(coordinators ? registeredByText : byText)(d?.byName ?? row.delivery?.byName, d?.byRole ?? row.delivery?.byRole)}`}
          >
            <p className="text-[13px] text-ink-2">{whenText(d?.at ?? row.delivery?.at)}</p>
            <p className="text-[13px] mt-1">{self ? 'No tienes que hacer nada más.' : t.noAction}</p>
          </NoticeBox>
        ) : (
          <NoticeBox tone="ok">
            <span className="font-semibold">
              ✓ {t.alreadyMine}, {whenText(d?.at ?? row.delivery?.at)}
            </span>
          </NoticeBox>
        )}
        {state !== 'pending' &&
          (d?.photoUrl ? (
            <img
              src={d.photoUrl}
              alt={self ? 'Tu foto' : `Foto de la entrega a ${name}`}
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
              className="w-full h-12 rounded-full border border-hairline text-accent text-[16px] font-semibold hover:bg-field"
            >
              Cambiar la foto o la nota
            </button>
            <p className="text-[12px] text-center text-ink-2">Puedes cambiarla mientras la actividad esté abierta.</p>
          </>
        )}
        {state === 'other' && !self && <p className="text-[13px] text-ink-2">{t.oneEach}</p>}
      </div>
    </Sheet>
  )
}
