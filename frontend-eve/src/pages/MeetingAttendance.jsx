import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import NotebookPersonSearch from './NotebookPersonSearch.jsx'
import MeetingAddSheet from './MeetingAddSheet.jsx'
import NotebookFace from './NotebookFace.jsx'
import useNotebookFaces from '../hooks/useNotebookFaces.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { PhotoSources } from './PersonPhotoPicker.jsx'
import { preparePhoto, uploadPreparedMeetingPhoto } from '../utils/photoUpload.js'
import { keepMeetingPhoto, keptMeetingPhotos } from '../utils/meetingPhotoQueue.js'
import { isNoSignal } from '../utils/personPhotoQueue.js'
import { flushMeetingPhotos } from '../utils/notebookSync.js'
import { useWorksOffline } from '../utils/offlineScreen.js'
import { downloadMeetingExcel, downloadMeetingPdf } from '../utils/meetingExport.js'
import { createdBy, useNotebookAux } from '../hooks/notebookAux.js'
import {
  ROLE_LABEL,
  attendanceView,
  dropGuest,
  dropSentMarks,
  meetingWhen,
  newClientId,
  pendingFor,
  queueGuest,
  queueMark,
  readCachedMeeting,
  readPending,
  rolesLine,
  timeLabel,
  withPending,
  writeCachedMeeting,
  writePending,
} from '../utils/notebook.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { signedInAs } from '../utils/offlineQueue.js'

const PAGE = 150
const OFFLINE_TEXT = 'Sin conexión: lo que marques en la lista queda en este equipo y se sube solo cuando vuelva la señal.'

const isNetworkError = (err) => !err.response || err.response.status >= 500

// Las primeras «limit» filas, repartidas en sus grupos (una lista de miles se pinta de a poco)
function firstRows(sections, limit) {
  const out = []
  let left = limit
  for (const s of sections) {
    if (left <= 0) break
    const rows = s.rows.slice(0, left)
    left -= rows.length
    out.push({ ...s, rows })
  }
  return out
}

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine !== false)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}

// Pasar lista de una reunión de «Mi libreta». Lo marcado se guarda primero en
// este equipo (utils/notebook.js) y se sube solo: con señal, al momento; sin
// señal, cuando vuelva. La lista también queda en el equipo para abrirla sin señal.
// startAdding: abre «+ Agregar» de una (desde el detalle del computador); onAddClosed: al cerrarlo.
export default function MeetingAttendance({ id, owner, onBack, startAdding = false, onAddClosed }) {
  useWorksOffline(OFFLINE_TEXT)
  const online = useOnline()
  const [confirm, confirmDialog] = useConfirm()
  // El Auxiliar del Visor no baja la lista y cambia o borra solo lo suyo (lo dice el servidor: canChange)
  const aux = useNotebookAux()
  // Los que se acaban de agregar con «+ Agregar» (su grupo sale con «N nuevos» y «Quitar este grupo»)
  const [fresh, setFresh] = useState(() => new Set())
  const [detail, setDetail] = useState(() => readCachedMeeting(owner, id))
  const [loadError, setLoadError] = useState('')
  const [pending, setPending] = useState(() => readPending(owner))
  const pendingRef = useRef(pending)
  const [storageFull, setStorageFull] = useState(false)
  const [syncError, setSyncError] = useState('')
  const [notice, setNotice] = useState('')
  const [filter, setFilter] = useState({ group: 'all', tab: 'all', query: '' })
  const [limit, setLimit] = useState(PAGE)
  const [sheet, setSheet] = useState(startAdding ? 'add' : null)
  const sending = useRef(false)

  const saveDetail = useCallback(
    (next) => {
      setDetail(next)
      writeCachedMeeting(owner, next)
    },
    [owner],
  )

  const load = useCallback(() => {
    api
      .get(`/notebook/meetings/${id}`)
      .then((res) => {
        saveDetail(res.data)
        setLoadError('')
      })
      .catch((err) => {
        if (err.response?.status === 404) return setLoadError('Esta reunión ya no está en tu libreta.')
        setLoadError(
          navigator.onLine === false
            ? 'Sin señal, y esta reunión no está guardada en este equipo. Ábrela una vez con señal para poder pasar lista sin señal.'
            : 'No se pudo cargar la reunión. Intenta de nuevo.',
        )
      })
  }, [id, saveDetail])

  useEffect(() => {
    load()
  }, [load])

  // Lo que falta subir: cada cambio se guarda en el equipo al momento
  const changePending = useCallback(
    (change) => {
      const next = change(pendingRef.current)
      pendingRef.current = next
      setPending(next)
      setStorageFull(!writePending(owner, next))
    },
    [owner],
  )

  // Subir lo de esta reunión: las marcas juntas y los de fuera de EVE de a uno. Antes de cada pedido revisa que siga
  // adentro quien lo guardó: si salió y entró otra persona en el equipo, espera a que vuelva (hallazgos n.º 58 y 110;
  // antes, lo que faltaba se subía con el pase de la otra cuenta, a una reunión suya)
  const flush = useCallback(async () => {
    if (sending.current || navigator.onLine === false || !signedInAs(owner)) return
    const mine = pendingFor(readPending(owner), id)
    if (!mine.marks.length && !mine.guests.length) return
    sending.current = true
    // Sin señal, o la respuesta llegó cuando ya había salido quien lo guardó (es de su sesión de antes): queda guardado
    const keep = (err) => isNetworkError(err) || !signedInAs(owner)
    try {
      if (mine.marks.length) {
        try {
          await api.post(`/notebook/meetings/${id}/marks`, { marks: mine.marks.map(({ cedula, here, at }) => ({ cedula, here, at })) })
          changePending((s) => dropSentMarks(s, id, mine.marks))
          setDetail((d) => {
            if (!d) return d
            const sent = new Map(mine.marks.map((m) => [m.cedula, m]))
            const next = {
              ...d,
              attendees: d.attendees.map((a) => {
                const m = sent.get(a.cedula)
                if (!m || (a.markedAt && a.markedAt > m.at)) return a
                return { ...a, arrivedAt: m.here ? (a.arrivedAt ?? m.at) : null, markedAt: m.at }
              }),
            }
            writeCachedMeeting(owner, next)
            return next
          })
          setSyncError('')
        } catch (err) {
          if (keep(err)) throw err
          changePending((s) => dropSentMarks(s, id, mine.marks))
          setSyncError(err.response?.data?.message || 'Unas marcas no se pudieron guardar.')
        }
      }
      for (const guest of mine.guests) {
        if (!signedInAs(owner)) break
        try {
          const res = await api.post(`/notebook/meetings/${id}/guests`, guest)
          changePending((s) => dropGuest(s, guest.clientId))
          setDetail((d) => {
            if (!d) return d
            const next = { ...d, guests: [...d.guests.filter((g) => g.clientId !== guest.clientId), res.data] }
            writeCachedMeeting(owner, next)
            return next
          })
        } catch (err) {
          if (keep(err)) throw err
          changePending((s) => dropGuest(s, guest.clientId))
          setSyncError(`${titleCaseName(guest.name)}: ${err.response?.data?.message || 'no se pudo guardar.'}`)
        }
      }
    } catch {
      // Sin señal, el servidor no respondió o entró otra persona: se queda en el equipo y se reintenta
    } finally {
      sending.current = false
    }
  }, [id, owner, changePending])

  const mineNow = pendingFor(pending, id)
  const waitingCount = mineNow.marks.length + mineNow.guests.length

  // Con cada marca (agrupadas si se toca rápido), al volver la señal y cada 20 s mientras quede algo
  useEffect(() => {
    if (!waitingCount) return
    const soon = setTimeout(flush, 600)
    const retry = setInterval(flush, 20000)
    return () => {
      clearTimeout(soon)
      clearInterval(retry)
    }
  }, [waitingCount, pending, flush])
  useEffect(() => {
    if (!online) return
    const now = setTimeout(flush, 0)
    return () => clearTimeout(now)
  }, [online, flush])

  const seen = useMemo(() => withPending(detail, pending), [detail, pending])
  const view = useMemo(() => (seen ? attendanceView(seen.attendees, filter) : null), [seen, filter])
  const sections = useMemo(() => (view ? firstRows(view.sections, limit) : []), [view, limit])
  const shownCedulas = useMemo(() => sections.flatMap((s) => s.rows.map((a) => a.cedula)), [sections])
  const faces = useNotebookFaces(shownCedulas, online)

  function toggle(a) {
    const mark = { meetingId: id, cedula: a.cedula, here: !a.arrivedAt, at: new Date().toISOString() }
    changePending((s) => queueMark(s, mark))
  }

  function setF(patch) {
    setFilter((f) => ({ ...f, ...patch }))
    setLimit(PAGE)
  }

  async function addFromEve(person) {
    try {
      const res = await api.post(`/notebook/meetings/${id}/attendees`, { cedula: person.cedula, here: true })
      saveDetail({ ...detail, attendees: [...detail.attendees.filter((a) => a.cedula !== res.data.cedula), res.data] })
      setNotice(`${res.data.name} quedó en la lista y marcado como que llegó.`)
      setSheet(null)
    } catch (err) {
      setNotice(err.response?.data?.message || 'No se pudo agregar. Intenta de nuevo.')
    }
  }

  function addGuest(guest) {
    changePending((s) => queueGuest(s, { meetingId: id, clientId: newClientId(), ...guest, at: new Date().toISOString() }))
    setNotice(`${titleCaseName(guest.name)} quedó en esta reunión como alguien que no está en la campaña.`)
    setSheet(null)
  }

  function closeAdd() {
    setSheet(null)
    onAddClosed?.()
  }

  // Lo que entró con «+ Agregar»: la reunión con la lista nueva y a quiénes se agregó
  function added({ added: cedulas = [], ...next }) {
    saveDetail(next)
    setFresh(new Set(cedulas))
    setNotice(
      cedulas.length === 1 ? 'Se agregó 1 persona a la lista, sin chulito.' : `Se agregaron ${cedulas.length.toLocaleString('es-CO')} personas a la lista, sin chulito.`,
    )
    setFilter((f) => ({ ...f, group: 'all', tab: 'all' }))
    closeAdd()
  }

  // «Quitar este grupo»: los de ese grupo que no han llegado (los que llegaron se quedan)
  async function removeGroup(section) {
    const missing = section.total - section.here
    const ok = await confirm({
      title: `¿Quitar «${section.title}»?`,
      message:
        missing === 1
          ? 'Se quita de la lista la persona de este grupo que no ha llegado. Los que llegaron se quedan.'
          : `Se quitan de la lista los ${missing.toLocaleString('es-CO')} de este grupo que no han llegado. Los que llegaron se quedan.`,
      confirmLabel: 'Quitar de la lista',
      danger: true,
    })
    if (!ok) return
    try {
      const res = await api.delete(`/notebook/meetings/${id}/groups/${encodeURIComponent(section.key)}`)
      setNotice(res.data.removed === 1 ? 'Se quitó 1 persona de la lista.' : `Se quitaron ${res.data.removed} personas de la lista.`)
      load()
    } catch {
      setNotice(navigator.onLine === false ? 'Sin señal: para quitar el grupo hace falta conexión.' : 'No se pudo quitar el grupo. Intenta de nuevo.')
    }
  }

  // Borrar la reunión (también desde el celular): su lista, quién llegó, los de fuera de EVE y las fotos
  async function removeMeeting() {
    const ok = await confirm({
      title: '¿Borrar esta reunión?',
      message: 'Se borran su lista, quién llegó, los de fuera de la campaña y las fotos. No se puede deshacer.',
      confirmLabel: 'Borrar reunión',
      danger: true,
    })
    if (!ok) return
    try {
      await api.delete(`/notebook/meetings/${id}`)
      // Lo que quedaba por subir de esta reunión ya no hace falta
      changePending((s) => ({ ...s, marks: s.marks.filter((m) => m.meetingId !== id), guests: s.guests.filter((g) => g.meetingId !== id) }))
      onBack()
    } catch (err) {
      setNotice(
        navigator.onLine === false
          ? 'Sin señal: para borrar la reunión hace falta conexión.'
          : err.response?.data?.message || 'No se pudo borrar la reunión. Intenta de nuevo.',
      )
    }
  }

  async function finish() {
    try {
      const res = await api.patch(`/notebook/meetings/${id}`, { finished: !detail.meeting.finishedAt })
      saveDetail({ ...detail, meeting: { ...detail.meeting, ...res.data } })
      if (res.data.finishedAt) onBack()
    } catch {
      setNotice('Sin señal: la reunión sigue abierta. La puedes terminar cuando vuelva la conexión; lo marcado no se pierde.')
    }
  }

  if (!seen) {
    return (
      <div className="max-w-2xl mx-auto space-y-4">
        <BackLink onBack={onBack} />
        {loadError ? <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink">{loadError}</p> : <Spinner />}
      </div>
    )
  }

  const { meeting } = seen
  const canChange = meeting.canChange !== false
  const shownNow = sections.reduce((n, s) => n + s.rows.length, 0)
  const pct = view.total ? Math.round((view.here / view.total) * 100) : 0
  const exclude = new Set(seen.attendees.map((a) => a.cedula))

  return (
    <div className="max-w-2xl mx-auto min-w-0 space-y-3 pb-28 sm:pb-6 [overflow-wrap:anywhere]">
      <div className="flex items-center gap-2">
        <BackLink onBack={onBack} />
        <span className="ml-auto">
          {!online ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-warn/15 text-warn text-[12px] font-semibold">
              📴 Sin señal
            </span>
          ) : waitingCount > 0 ? (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-field text-ink-2 text-[12px] font-semibold">
              Subiendo {waitingCount}…
            </span>
          ) : (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-ok/10 text-ok text-[12px] font-semibold">✓ Al día</span>
          )}
        </span>
      </div>

      <div>
        <h2 className="font-display text-[24px] sm:text-[28px] leading-tight font-bold tracking-title text-ink">{meeting.name}</h2>
        <p className="text-[14px] text-ink-2 mt-0.5">
          {[meeting.place, meetingWhen(meeting.startsAt), createdBy(meeting.by)].filter(Boolean).join(' · ')}
        </p>
      </div>

      <section aria-label="Cuántos llegaron" className="bg-surface rounded-card shadow-card-sm px-4 py-3.5 space-y-2">
        <div className="flex items-baseline gap-2">
          <p role="status" className="font-display text-[28px] font-bold tracking-title text-ink tabular-nums">
            {view.here.toLocaleString('es-CO')}{' '}
            <span className="text-[16px] font-medium text-ink-2">de {view.total.toLocaleString('es-CO')} llegaron</span>
          </p>
          <span className="ml-auto text-[14px] text-ink-2">Faltan {view.missing.toLocaleString('es-CO')}</span>
        </div>
        <div aria-hidden="true" className="h-2 rounded-full bg-hairline overflow-hidden">
          <div className="h-full bg-ok rounded-full transition-all" style={{ width: `${pct}%` }} />
        </div>
        {view.total > 0 && <p className="text-[13px] text-ink">{rolesLine(view.roles)}</p>}
        <p className="text-[12px] text-ink-2">
          {waitingCount > 0
            ? `${waitingCount === 1 ? '1 cambio guardado' : `${waitingCount} cambios guardados`} en este equipo: se ${waitingCount === 1 ? 'sube' : 'suben'} solo${waitingCount === 1 ? '' : 's'} con señal.`
            : 'Lo que marques queda en el celular y se sube solo, también si se va la señal.'}
        </p>
        {storageFull && (
          <p className="text-[13px] text-bad">Este equipo no tiene espacio para guardar más marcas: conéctate para subirlas.</p>
        )}
        {syncError && <p className="text-[13px] text-bad">{syncError}</p>}
      </section>

      {notice && (
        <p role="status" className="flex items-start gap-2 bg-accent/10 text-ink rounded-card-sm px-3 py-2 text-[14px]">
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="text-ink-2 px-1" aria-label="Cerrar aviso">
            ×
          </button>
        </p>
      )}

      {view.chips.length > 0 && (
        <div role="group" aria-label="Ver por coordinador" className="flex gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-0.5">
          {view.chips.map((c) => (
            <button
              key={c.key}
              type="button"
              aria-pressed={filter.group === c.key}
              onClick={() => setF({ group: c.key })}
              className={`shrink-0 min-h-9 px-3 rounded-full border text-[13px] whitespace-nowrap ${filter.group === c.key ? 'border-accent bg-accent text-white font-semibold' : 'border-hairline bg-surface text-ink'}`}
            >
              {c.label} · {c.here}/{c.total}
            </button>
          ))}
        </div>
      )}

      <div className="flex gap-2">
        <label className="flex-1 min-w-0">
          <span className="sr-only">Buscar en la lista</span>
          <input
            type="search"
            value={filter.query}
            onChange={(e) => setF({ query: e.target.value })}
            placeholder="Buscar por nombre o cédula"
            className="w-full h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[16px] text-ink"
          />
        </label>
        <button
          type="button"
          onClick={() => setSheet('add')}
          className="shrink-0 min-h-11 px-3.5 rounded-card-sm bg-accent/10 text-accent text-[14px] font-bold"
        >
          + Agregar
        </button>
      </div>

      <div role="tablist" aria-label="Ver" className="grid grid-cols-3 gap-1 p-1 bg-field rounded-card-sm">
        {[
          ['all', 'Todos', view.tabs.all],
          ['missing', 'Faltan', view.tabs.missing],
          ['here', 'Llegaron', view.tabs.here],
        ].map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={filter.tab === key}
            onClick={() => setF({ tab: key })}
            className={`min-h-9 rounded-[9px] text-[14px] ${filter.tab === key ? 'bg-surface shadow-card-sm font-semibold text-ink' : 'text-ink-2'}`}
          >
            {label} · {count.toLocaleString('es-CO')}
          </button>
        ))}
      </div>

      {view.total === 0 && (
        <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink-2">
          La lista está vacía. Agrega a cada persona cuando llegue, o grupos enteros, con «+ Agregar».
        </p>
      )}
      {view.total > 0 && view.shown === 0 && (
        <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink-2">
          {filter.query
            ? `Nadie con «${filter.query.trim()}» ${filter.group === 'all' ? 'en esta lista' : 'en este grupo'}. Si falta, agrégalo con «+ Agregar».`
            : filter.tab === 'missing'
              ? 'Llegaron todos. 🎉'
              : 'Todavía no has marcado a nadie.'}
        </p>
      )}

      {sections.map((s) => {
        const newHere = fresh.size ? (view.sections.find((x) => x.key === s.key)?.rows ?? s.rows).filter((a) => fresh.has(a.cedula)).length : 0
        return (
        <section key={s.key} aria-label={s.title} className="space-y-1.5">
          <div className="flex items-center gap-2 px-1 pt-1">
            <h3 className="min-w-0 text-[13px] font-semibold uppercase tracking-wide text-ink-2">{s.title}</h3>
            {newHere > 0 && (
              <span className="shrink-0 px-2 py-0.5 rounded-full bg-accent/10 text-accent text-[11px] font-bold">
                {newHere === 1 ? '1 nuevo' : `${newHere} nuevos`}
              </span>
            )}
            <span className="ml-auto shrink-0 whitespace-nowrap text-[13px] text-ink">
              {s.here} de {s.total}
            </span>
          </div>
          <ul className={`bg-surface rounded-card shadow-card-sm overflow-hidden divide-y divide-hairline ${newHere > 0 ? 'ring-2 ring-accent/40' : ''}`}>
            {s.rows.map((a) => {
              const here = !!a.arrivedAt
              const coord = a.role === 'coordinator'
              return (
                <li key={a.cedula}>
                  <button
                    type="button"
                    aria-pressed={here}
                    aria-label={`${a.name}, ${(ROLE_LABEL[a.role] ?? '').toLowerCase()}: ${here ? 'llegó. Toca para quitar la marca.' : 'toca para marcar que llegó.'}`}
                    onClick={() => toggle(a)}
                    className={`w-full min-h-[60px] flex items-center gap-3 pl-3.5 pr-3 py-2 text-left transition-colors ${here ? 'bg-ok/5' : 'bg-surface hover:bg-field'}`}
                  >
                    <NotebookFace name={a.name} thumb={faces.get(a.cedula)} strong={coord} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[15px] font-semibold text-ink truncate">{titleCaseName(a.name)}</span>
                      <span className="flex items-center gap-1.5 mt-0.5 text-[12px] min-w-0">
                        <span
                          className={`shrink-0 px-1.5 rounded-md font-semibold ${coord ? 'bg-accent/10 text-accent' : 'bg-field text-ink-2'}`}
                        >
                          {ROLE_LABEL[a.role]}
                        </span>
                        <span className={`truncate ${here ? 'text-ok' : 'text-ink-2'}`}>
                          {[here ? `Llegó ${timeLabel(a.arrivedAt)}` : null, a.detail, a.pending ? 'por subir' : null]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className={`w-10 h-10 shrink-0 rounded-full border-2 flex items-center justify-center ${here ? 'bg-ok border-ok text-white' : 'bg-surface border-hairline'}`}
                    >
                      {here && (
                        <svg
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="m5 12 5 5L20 7" />
                        </svg>
                      )}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          {newHere > 0 && s.key && canChange && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => removeGroup(s)}
                disabled={!online}
                className="min-h-9 px-2 text-[13px] font-semibold text-bad disabled:opacity-50"
              >
                Quitar este grupo (los que no han llegado)
              </button>
            </div>
          )}
        </section>
        )
      })}
      {view.shown > shownNow && (
        <button
          type="button"
          onClick={() => setLimit((n) => n + PAGE)}
          className="w-full min-h-11 rounded-card-sm bg-surface shadow-card-sm text-[14px] font-semibold text-accent"
        >
          Ver {Math.min(PAGE, view.shown - shownNow)} más (van {shownNow.toLocaleString('es-CO')} de {view.shown.toLocaleString('es-CO')})
        </button>
      )}

      <section aria-label="No están en la campaña" className="bg-surface rounded-card shadow-card-sm p-4 space-y-2">
        <div className="flex items-center gap-2">
          <h3 className="text-[15px] font-semibold text-ink">No están en la campaña · {seen.guests.length}</h3>
          <button
            type="button"
            onClick={() => setSheet('guest')}
            className="ml-auto min-h-10 px-3 rounded-full bg-accent/10 text-accent text-[14px] font-semibold"
          >
            + Llegó alguien
          </button>
        </div>
        {seen.guests.length === 0 ? (
          <p className="text-[13px] text-ink-2">
            Si llega alguien que no está en la campaña, anótalo aquí con su nombre y celular. Funciona también sin señal.
          </p>
        ) : (
          <ul className="divide-y divide-hairline">
            {seen.guests.map((g) => (
              <li key={g.clientId} className="py-2 text-[14px]">
                <span className="font-medium text-ink">{g.name}</span>
                <span className="text-ink-2">
                  {[g.phone, g.note, g.pending ? 'por subir' : null].filter(Boolean).map((t) => ` · ${t}`)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <MeetingPhotos id={id} owner={owner} photos={detail?.photos ?? []} online={online} onChanged={load} />

      {/* El Auxiliar del Visor no baja la lista: la bajan el Visor o el admin */}
      {!aux && (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => downloadMeetingExcel(seen)}
            className="min-h-11 rounded-card-sm border border-hairline bg-surface text-[14px] font-semibold text-ink"
          >
            ⬇ Bajar Excel
          </button>
          <button
            type="button"
            onClick={() => downloadMeetingPdf(seen)}
            className="min-h-11 rounded-card-sm border border-hairline bg-surface text-[14px] font-semibold text-ink"
          >
            ⬇ Bajar PDF
          </button>
        </div>
      )}

      {canChange ? (
        <button type="button" onClick={removeMeeting} className="w-full min-h-11 text-[14px] font-medium text-bad">
          Borrar esta reunión
        </button>
      ) : (
        <p className="text-center text-[13px] text-ink-2">Puedes pasar lista y subir fotos. Solo quien la creó o el Visor la pueden borrar.</p>
      )}

      <div className="fixed sm:static bottom-0 inset-x-0 z-20 bg-surface sm:bg-transparent border-t border-hairline sm:border-0 px-4 sm:px-0 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-0">
        <button
          type="button"
          onClick={finish}
          className={`w-full h-12 rounded-full text-[16px] font-semibold ${meeting.finishedAt ? 'border border-hairline bg-surface text-ink' : 'bg-accent text-white hover:bg-accent-hover'}`}
        >
          {meeting.finishedAt ? 'Volver a abrir la reunión' : 'Terminar reunión'}
        </button>
        <p className="text-center text-[12px] text-ink-2 mt-1.5">
          {meeting.finishedAt
            ? 'Terminada. Igual puedes seguir marcando a los que llegaron tarde.'
            : 'Después puedes seguir marcando a los que lleguen tarde.'}
        </p>
      </div>

      {sheet === 'add' && (
        <MeetingAddSheet
          meetingId={id}
          inList={exclude}
          online={online}
          onPerson={() => setSheet('eve')}
          onGuest={() => setSheet('guest')}
          onAdded={added}
          onClose={closeAdd}
        />
      )}
      {sheet === 'eve' && (
        <Sheet title="Una persona de la campaña" subtitle="Queda en la lista y marcada como que llegó" onClose={() => setSheet(null)}>
          <NotebookPersonSearch label="Buscar" placeholder="Nombre o cédula" exclude={exclude} onPick={addFromEve} autoFocus />
        </Sheet>
      )}
      {sheet === 'guest' && <GuestSheet onClose={() => setSheet(null)} onSave={addGuest} />}
      {confirmDialog}
    </div>
  )
}

function BackLink({ onBack }) {
  const aux = useNotebookAux()
  return (
    <button
      type="button"
      onClick={onBack}
      className="min-h-11 -ml-1 px-1 inline-flex items-center gap-1 text-[15px] font-medium text-accent"
    >
      <span aria-hidden="true">‹</span> {aux ? 'Libreta' : 'Mi libreta'}
    </button>
  )
}

function Spinner() {
  return (
    <div className="flex justify-center py-16">
      <div className="animate-spin h-8 w-8 border-4 border-accent border-t-transparent rounded-full" />
    </div>
  )
}

// Alguien que llegó y no está en EVE: nombre, celular y una nota (sirve sin señal)
function GuestSheet({ onClose, onSave }) {
  const [form, setForm] = useState({ name: '', phone: '', note: '' })
  const [error, setError] = useState('')
  function save(e) {
    e.preventDefault()
    if (!form.name.trim()) return setError('Escribe el nombre.')
    if (form.phone && !/^[0-9 +()-]+$/.test(form.phone)) return setError('El celular solo lleva números.')
    onSave({ name: form.name.trim(), phone: form.phone.trim() || null, note: form.note.trim() || null })
  }
  const field = 'w-full h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[16px] text-ink'
  return (
    <Sheet title="Llegó alguien que no está en la campaña" subtitle="Queda en esta reunión. Funciona sin señal." onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <label className="block">
          <span className="block text-[14px] font-medium text-ink mb-1.5">Nombre</span>
          <input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            maxLength={120}
            autoFocus
            className={field}
          />
        </label>
        <label className="block">
          <span className="block text-[14px] font-medium text-ink mb-1.5">Celular (opcional)</span>
          <input
            type="tel"
            inputMode="tel"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            maxLength={30}
            className={field}
          />
        </label>
        <label className="block">
          <span className="block text-[14px] font-medium text-ink mb-1.5">Nota (opcional)</span>
          <input
            value={form.note}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
            maxLength={500}
            placeholder="Ej.: es de la junta de acción comunal"
            className={field}
          />
        </label>
        {error && (
          <p role="alert" className="text-[14px] text-bad">
            {error}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="h-12 rounded-full border border-hairline bg-surface text-[15px] font-medium text-ink"
          >
            Cancelar
          </button>
          <button type="submit" className="h-12 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover">
            Guardar
          </button>
        </div>
      </form>
    </Sheet>
  )
}

// Las fotos de la reunión (con señal): Cámara y Galería, y verlas grandes
// Las fotos de la reunión: Cámara y Galería, y verlas grandes. Sin señal (o si
// la subida se corta) la foto queda achicada en este equipo con «Por subir» y se
// sube sola al volver la señal o al abrir EVE (ver meetingPhotoQueue.js).
function MeetingPhotos({ id, owner, photos, online, onChanged }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null)
  const [kept, setKept] = useState([])

  const refreshKept = useCallback(() => {
    keptMeetingPhotos(owner, id)
      .then((rows) => setKept(rows.map((p) => ({ id: p.id, src: URL.createObjectURL(p.thumb) }))))
      .catch(() => setKept([]))
  }, [owner, id])

  // Las miniaturas de lo guardado se muestran desde el equipo (y se sueltan al cambiar)
  useEffect(() => () => kept.forEach((p) => URL.revokeObjectURL(p.src)), [kept])

  // Al abrir, al volver la señal y cada 20 s mientras quede algo: subir lo guardado
  const sendKept = useCallback(async () => {
    const res = await flushMeetingPhotos(owner, id)
    if (res.sent || res.refused.length) {
      if (res.refused.length) setError(`Una foto no se pudo subir: ${res.refused[0]}`)
      onChanged()
    }
    refreshKept()
  }, [owner, id, onChanged, refreshKept])

  useEffect(() => {
    const first = setTimeout(online ? sendKept : refreshKept, 0)
    return () => clearTimeout(first)
  }, [online, sendKept, refreshKept])
  useEffect(() => {
    if (!kept.length || !online) return undefined
    const retry = setInterval(sendKept, 20000)
    return () => clearInterval(retry)
  }, [kept.length, online, sendKept])

  async function upload(file) {
    setBusy(true)
    setError('')
    try {
      const prepared = await preparePhoto(file)
      if (navigator.onLine !== false) {
        try {
          await uploadPreparedMeetingPhoto(id, prepared)
          onChanged()
          return
        } catch (err) {
          if (!isNoSignal(err)) throw err
        }
      }
      await keepMeetingPhoto(owner, id, prepared)
      refreshKept()
    } catch (err) {
      setError(err.serverMessage || err.message || 'No se pudo guardar la foto.')
    } finally {
      setBusy(false)
    }
  }

  async function remove(photo) {
    try {
      await api.delete(`/notebook/meetings/${id}/photos/${photo.id}`)
      setOpen(null)
      onChanged()
    } catch {
      setError('No se pudo borrar la foto. Intenta de nuevo.')
    }
  }

  const total = photos.length + kept.length
  return (
    <section aria-label="Fotos de la reunión" className="bg-surface rounded-card shadow-card-sm p-4 space-y-3">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-[15px] font-semibold text-ink">Fotos de la reunión · {total}</h3>
        {kept.length > 0 && (
          <span className="shrink-0 px-2.5 py-1 rounded-full bg-warn/15 text-warn text-[12px] font-semibold">Por subir · {kept.length}</span>
        )}
      </div>
      {total > 0 && (
        <div className="flex flex-wrap gap-2">
          {photos.map((p, i) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setOpen(p)}
              className="w-20 h-20 rounded-card-sm overflow-hidden bg-field"
              aria-label={`Ver la foto ${i + 1}`}
            >
              {p.thumbUrl && <img src={p.thumbUrl} alt="" loading="lazy" className="w-full h-full object-cover" />}
            </button>
          ))}
          {kept.map((p) => (
            <span key={p.id} className="relative w-20 h-20 rounded-card-sm overflow-hidden bg-field ring-2 ring-warn" role="img" aria-label="Foto por subir">
              <img src={p.src} alt="" className="w-full h-full object-cover" />
              <span className="absolute inset-x-1 bottom-1 rounded bg-surface/90 text-warn text-[10px] font-bold text-center">Por subir</span>
            </span>
          ))}
        </div>
      )}
      {total < 30 ? (
        <PhotoSources who="la reunión" disabled={busy} onPick={upload} />
      ) : (
        <p className="text-[13px] text-ink-2">Cada reunión guarda hasta 30 fotos.</p>
      )}
      {busy && <p className="text-[13px] text-ink-2">Guardando la foto…</p>}
      {kept.length > 0 && (
        <p className="text-[12px] text-ink-2">
          Las de borde naranja ya están achicadas en este equipo y se suben solas con señal, también si cierras la app y la abres después.
        </p>
      )}
      {error && <p className="text-[13px] text-bad">{error}</p>}
      {open && (
        <Sheet title="Foto de la reunión" onClose={() => setOpen(null)} wide>
          {open.url && <img src={open.url} alt="Foto de la reunión" className="w-full rounded-card-sm" />}
          {open.authorName && <p className="mt-2 text-[13px] text-ink-2">La subió {open.authorName}</p>}
          {open.canRemove !== false && (
            <button
              type="button"
              onClick={() => remove(open)}
              disabled={!online}
              className="mt-3 w-full min-h-11 text-[14px] font-medium text-bad disabled:opacity-50"
            >
              Borrar esta foto
            </button>
          )}
        </Sheet>
      )}
    </section>
  )
}
