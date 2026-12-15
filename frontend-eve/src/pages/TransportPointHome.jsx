import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import api from '../api/axios.js'
import useHeartbeat from '../hooks/useHeartBeat.js'
import useConfirm from '../hooks/useConfirm.jsx'
import useTransportStream from '../hooks/useTransportStream.js'
import Sheet from './Sheet.jsx'
import { LogoutButton } from './AccountControls.jsx'
import { preparePhoto } from '../utils/photoUpload.js'
import { isUnreachable, ownerOf } from '../utils/offlineQueue.js'
import { keptKey } from '../utils/offlineData.js'
import { showError } from '../utils/notice.js'
import { dropOp, flushOps, keepOp, pendingOps } from '../utils/transportQueue.js'
import { PUSH_TEXT, enablePush, pushState } from '../utils/webPush.js'
import {
  applyPending,
  carsText,
  cedulaTail,
  clockLabel,
  dayLabel,
  fold,
  initials,
  newClientId,
  normalizePlate,
  phoneLabel,
  plateLabel,
  plateTyping,
  searchLeaders,
  timeLabel,
  titleName,
} from '../utils/transport.js'
import { Plate, Progress, inputClass, primaryButton, secondaryButton } from './transportUi.jsx'

// El Encargado de un punto de transporte, el día de elecciones (ver
// docs/adr/0002 y 0003). El mismo usuario se abre en varios celulares y cada
// uno dice quién lo usa. Se entrega un carro en segundos (líder, placa y una
// foto), se anotan los que llegan sin líder y, si faltan, «Necesito más
// carros». Todo funciona sin señal: queda en el celular y sube solo.

const UNDO_MINUTES = 30
// Lo del punto en el celular (la lista de líderes y placas, quién lo usa): con su dueño, como lo demás que se guarda
// en el equipo; se borra al salir y cuando entra otra persona (ver forgetKept en offlineData.js)
const key = (device, what) => keptKey(device, `punto-${what}`)
const readJson = (k) => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? 'null')
  } catch {
    return null
  }
}
const writeJson = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {
    // Sin espacio: se sigue con lo que hay en pantalla
  }
}

export default function TransportPointHome({ user, onLogout }) {
  useHeartbeat()
  const owner = user.username
  const device = ownerOf(user)
  const [who, setWho] = useState(() => localStorage.getItem(key(device, 'quien')) || '')
  const [server, setServer] = useState(() => readJson(key(device, 'estado')))
  const [data, setData] = useState(() => readJson(key(device, 'datos')))
  const [ops, setOps] = useState([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [sheet, setSheet] = useState(null)
  const [confirm, confirmDialog] = useConfirm()
  // «Listo: …» abajo, sin ventana que haya que cerrar (en el punto no hay tiempo para un toque de más)
  const [toast, setToast] = useState('')
  useEffect(() => {
    if (!toast) return undefined
    const t = setTimeout(() => setToast(''), 3500)
    return () => clearTimeout(t)
  }, [toast])
  // La hora, al minuto: «Corregir» solo en los primeros 30 minutos
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])

  const refreshOps = useCallback(
    () =>
      pendingOps(owner)
        .then(setOps)
        .catch(() => setOps([])),
    [owner],
  )

  const load = useCallback(async () => {
    try {
      const r = await api.get('/transport/point/state')
      setServer(r.data)
      writeJson(key(device, 'estado'), r.data)
      setError('')
    } catch (err) {
      if (!isUnreachable(err)) setError(err.response?.data?.message || 'No se pudo cargar el punto')
    }
  }, [device])

  const loadData = useCallback(async () => {
    try {
      const r = await api.get('/transport/point/offline-data')
      setData(r.data)
      writeJson(key(device, 'datos'), r.data)
    } catch {
      // Sin señal: se busca con lo que quedó guardado
    }
  }, [device])

  // restart: al volver la señal, cortar la subida que quedó colgada y empezar otra (ver transportQueue.js)
  const flush = useCallback(
    async ({ restart = false } = {}) => {
      setSending(true)
      try {
        const res = await flushOps(owner, { restart })
        for (const f of res.failed) showError('Algo no se guardó', { response: { data: { message: f.message } } })
        if (res.sent > 0 || res.failed.length) await load()
      } finally {
        await refreshOps()
        setSending(false)
      }
    },
    [owner, load, refreshOps],
  )

  useEffect(() => {
    let alive = true
    ;(async () => {
      await refreshOps()
      await flush()
      if (!alive) return
      await load()
      await loadData()
    })()
    const retry = setInterval(() => {
      pendingOps(owner)
        .then((list) => list.length && flush())
        .catch(() => undefined)
    }, 30_000)
    const refreshData = setInterval(loadData, 10 * 60_000)
    // Volvió la señal: lo pendiente sube ya, aunque una subida haya quedado colgada cuando se fue
    const onOnline = () => flush({ restart: true })
    window.addEventListener('online', onOnline)
    return () => {
      alive = false
      clearInterval(retry)
      clearInterval(refreshData)
      window.removeEventListener('online', onOnline)
    }
  }, [owner, flush, load, loadData, refreshOps])

  useTransportStream('/transport/point/stream', () => load())

  const view = useMemo(() => applyPending(server, ops), [server, ops])

  // Al salir se borra del celular lo del punto (App.jsx, forgetKept); lo que no ha subido se queda
  const logoutMessage = ops.length
    ? `Hay ${ops.length === 1 ? '1 cosa' : `${ops.length} cosas`} sin subir. Si sales, sube cuando vuelvas a entrar en este celular. Mejor espera a tener señal.`
    : undefined

  async function queue(op) {
    await keepOp({ ...op, owner })
    await refreshOps()
    flush()
  }

  if (!who) {
    return (
      <WhoScreen
        server={server}
        onLogout={onLogout}
        onPick={(name) => {
          localStorage.setItem(key(device, 'quien'), name)
          setWho(name)
        }}
      />
    )
  }

  if (!view) {
    return (
      <Shell title="Punto de transporte" who={who} onChangeWho={() => setWho('')} onLogout={onLogout}>
        <p className="rounded-card bg-surface p-4 text-[14px] shadow-card-sm text-ink-2">
          {error || (navigator.onLine ? 'Cargando…' : 'Sin señal. La primera vez en este celular necesitas internet.')}
        </p>
      </Shell>
    )
  }

  const { counts } = view
  const pendingCount = ops.length
  const syncPill =
    pendingCount === 0 ? (
      <span
        role="status"
        className="flex items-center gap-1.5 whitespace-nowrap rounded-full bg-ok/10 px-2.5 py-1 text-[12px] font-semibold text-[#1B6E33]"
      >
        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-ok" />
        Todo guardado
      </span>
    ) : (
      <span
        role="status"
        className="flex items-center gap-1.5 whitespace-nowrap rounded-full bg-warn/15 px-2.5 py-1 text-[12px] font-semibold text-[#8A4B00]"
      >
        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-warn" />
        {sending && navigator.onLine ? `Subiendo ${pendingCount}…` : `Sin señal: ${pendingCount} por subir`}
      </span>
    )

  async function undo(item) {
    const ok = await confirm({
      title: `Corregir ${plateLabel(item.plate)}`,
      message: item.leaderName
        ? `Se quita la entrega a ${titleName(item.leaderName)}. Si el carro sigue en el punto, queda esperando líder.`
        : 'Se quita este carro de los que esperan líder.',
      confirmLabel: 'Corregir',
      danger: true,
    })
    if (!ok) return
    if (item.pending) {
      await dropOp(item.clientId)
      await refreshOps()
      return
    }
    await queue({ id: newClientId(), kind: 'undo', path: `/transport/point/deliveries/${item.deliverClientId ?? item.clientId}`, body: {} })
  }

  async function resolve() {
    const r = view.request
    if (r.pending) {
      await dropOp(r.clientId)
      await refreshOps()
      return
    }
    await queue({ id: newClientId(), kind: 'resolve', path: `/transport/point/requests/${r.id}/resolve`, body: { by: who } })
    setToast('Listo: el admin ve que ya se solucionó')
  }

  return (
    <Shell
      title={view.point.name}
      who={who}
      onChangeWho={() => setWho('')}
      onLogout={onLogout}
      logoutMessage={logoutMessage}
      pill={syncPill}
    >
      {view.settings.practice && (
        <p role="status" className="rounded-card-sm bg-accent/10 px-3 py-2.5 text-[13px] text-ink">
          <b>Modo práctica.</b>{' '}
          {view.settings.electionDay
            ? `Lo que anotes antes del ${dayLabel(view.settings.electionDay, { year: false })} no cuenta.`
            : 'Lo que anotes ahora no cuenta.'}
        </p>
      )}
      {error && <p className="rounded-card-sm bg-bad/10 px-3 py-2 text-[13px] text-bad">{error}</p>}

      {view.request && (
        <section role="alert" aria-label="Pediste carros" className="space-y-2.5 rounded-card border-2 border-bad bg-bad/10 p-4">
          <div>
            <p className="text-[18px] font-bold text-[#8A0014]">
              Pediste {view.request.howMany ? carsText(view.request.howMany) : 'carros'} · {timeLabel(view.request.createdAt)}
            </p>
            <p className="text-[13px] text-ink">
              {view.request.coordinatorName ? `Para líderes de ${titleName(view.request.coordinatorName)} · ` : ''}lo pidió{' '}
              {titleName(view.request.requestedBy)}
              {view.request.pending && ' · se manda apenas haya señal'}
            </p>
          </div>
          {view.request.reply ? (
            <div className="rounded-card-sm bg-surface px-3 py-2">
              <p className="text-[12px] font-semibold text-ink-2">El admin respondió · {timeLabel(view.request.repliedAt)}</p>
              <p className="text-[15px] font-semibold text-ink">«{view.request.reply}»</p>
            </div>
          ) : (
            <p className="text-[13px] text-ink-2">Esperando que el admin responda…</p>
          )}
          <button
            type="button"
            onClick={resolve}
            className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-card bg-[#1B6E33] text-[18px] font-bold text-white"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
            Ya se solucionó
          </button>
          <button
            type="button"
            onClick={() => setSheet({ kind: 'request' })}
            className="w-full py-1 text-[14px] font-semibold text-[#8A0014]"
          >
            Siguen faltando: avisar otra vez
          </button>
        </section>
      )}

      <section aria-label="Cómo va el punto" className="space-y-2 rounded-card bg-surface p-4 shadow-card-sm">
        <p className="flex items-baseline gap-2">
          <b className="font-display text-[30px] leading-tight text-ink">
            {counts.delivered} de {counts.need}
          </b>
          <span className="text-[14px] text-ink-2">carros entregados</span>
        </p>
        <Progress value={counts.delivered} total={counts.need} />
        {clockLabel(view.point.deadline) && (
          <p className="text-[13px] text-ink-2">
            Los líderes pueden llegar hasta las <b className="text-ink">{clockLabel(view.point.deadline)}</b>
          </p>
        )}
        <p className="text-[13px] text-ink-2">
          Faltan {counts.missing} ·{' '}
          <b className="text-ink">{counts.waiting === 1 ? '1 carro esperando líder' : `${counts.waiting} carros esperando líder`}</b>
        </p>
        <ul className="space-y-1.5 pt-1">
          {view.coordinators.map((c) => (
            <li key={c.cedula} className="grid grid-cols-[minmax(0,1fr)_84px_64px] items-center gap-2.5 text-[13px]">
              <span className="truncate">{titleName(c.name)}</span>
              <Progress value={c.delivered} total={c.cars} thin />
              <b className="text-right">
                {c.delivered} de {c.cars}
              </b>
            </li>
          ))}
        </ul>
      </section>

      <button
        type="button"
        onClick={() => setSheet({ kind: 'deliver' })}
        className="flex min-h-[58px] w-full items-center justify-center gap-2.5 rounded-card bg-accent text-[18px] font-bold text-white"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M5 17h14v-5l-2-5H7l-2 5v5Z" />
          <circle cx="8" cy="17" r="2" />
          <circle cx="16" cy="17" r="2" />
        </svg>
        Entregar carro
      </button>
      <button type="button" onClick={() => setSheet({ kind: 'arrived' })} className={`${secondaryButton} w-full min-h-[48px] rounded-card`}>
        Llegó un carro, todavía sin líder
      </button>

      {view.waiting.length > 0 && (
        <section aria-label="Esperando líder" className="rounded-card bg-surface px-3 py-1 shadow-card-sm">
          <h2 className="pb-0.5 pt-2 text-[12px] font-semibold uppercase tracking-wide text-ink-2">
            Esperando líder · {view.waiting.length}
          </h2>
          {view.waiting.map((w) => (
            <div key={w.clientId} className="flex items-center gap-2.5 border-t border-hairline py-2 first:border-t-0">
              <Plate plate={w.plate} />
              <span className="flex-1 min-w-0 text-[13px] text-ink-2">
                Desde las {timeLabel(w.arrivedAt)}
                {w.driverName && (
                  <span className="block truncate">
                    {titleName(w.driverName)}
                    {w.driverPhone ? ` · ${phoneLabel(w.driverPhone)}` : ''}
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={() => setSheet({ kind: 'deliver', waiting: w })}
                className="min-h-[38px] rounded-full border border-accent px-3 text-[13px] font-semibold text-accent"
              >
                Entregar
              </button>
            </div>
          ))}
        </section>
      )}

      {view.recent.length > 0 && (
        <section aria-label="Últimas entregas" className="rounded-card bg-surface px-3 py-1 shadow-card-sm">
          <h2 className="pb-0.5 pt-2 text-[12px] font-semibold uppercase tracking-wide text-ink-2">Últimas entregas</h2>
          {view.recent.map((d) => {
            const recentEnough = now - new Date(d.deliveredAt).getTime() < UNDO_MINUTES * 60_000
            return (
              <div
                key={d.deliverClientId ?? d.clientId}
                className="flex items-center gap-2.5 border-t border-hairline py-2 first:border-t-0"
              >
                {d.thumbUrl ? (
                  <img src={d.thumbUrl} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span
                    aria-hidden="true"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-field text-[10px] text-ink-2"
                  >
                    {d.hasPhoto ? 'Foto' : 'Sin foto'}
                  </span>
                )}
                <span className="flex-1 min-w-0 text-[13px]">
                  <span className="block truncate text-[14px]">
                    <b>{plateLabel(d.plate)}</b> → {titleName(d.leaderName)}
                  </span>
                  <span className="text-[12px] text-ink-2">
                    {[
                      d.coordinatorName && `de ${titleName(d.coordinatorName)}`,
                      timeLabel(d.deliveredAt),
                      d.deliveredBy && titleName(d.deliveredBy),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    {d.pending && ' · por subir'}
                  </span>
                </span>
                {recentEnough && (
                  <button type="button" onClick={() => undo(d)} className="min-h-[38px] px-1.5 text-[12px] font-semibold text-ink-2">
                    Corregir
                  </button>
                )}
              </div>
            )
          })}
        </section>
      )}

      {!view.request && (
        <button
          type="button"
          onClick={() => setSheet({ kind: 'request' })}
          className="flex min-h-[50px] w-full items-center justify-center rounded-card border-2 border-bad bg-surface text-[16px] font-bold text-bad"
        >
          Necesito más carros
        </button>
      )}
      <PushRow />

      {sheet?.kind === 'deliver' && (
        <DeliverSheet
          view={view}
          data={data}
          waiting={sheet.waiting}
          confirm={confirm}
          onClose={() => setSheet(null)}
          onDeliver={async (op) => {
            await queue({ ...op, body: { ...op.body, by: who } })
            setSheet(null)
            setToast(`Listo: ${plateLabel(op.body.plate)} → ${titleName(op.body.leaderDisplay).split(' ').slice(0, 2).join(' ')}`)
          }}
        />
      )}
      {sheet?.kind === 'arrived' && (
        <ArrivedSheet
          trusted={data?.trusted}
          onClose={() => setSheet(null)}
          onSave={async (body) => {
            const id = newClientId()
            await queue({
              id,
              kind: 'delivery',
              path: '/transport/point/deliveries',
              body: { ...body, clientId: id, by: who, at: new Date().toISOString() },
            })
            setSheet(null)
            setToast(`${plateLabel(body.plate)} queda esperando líder`)
          }}
        />
      )}
      {sheet?.kind === 'request' && (
        <RequestSheet
          coordinators={view.coordinators}
          onClose={() => setSheet(null)}
          onSend={async (body) => {
            const id = newClientId()
            await queue({ id, kind: 'request', path: '/transport/point/requests', body: { ...body, clientId: id, by: who } })
            setSheet(null)
          }}
        />
      )}
      {toast && (
        <p
          role="status"
          className="fixed inset-x-4 bottom-4 z-[70] mx-auto max-w-md rounded-card bg-[#1D1D1F] px-4 py-3 text-center text-[15px] font-semibold text-white shadow-lg"
        >
          {toast}
        </p>
      )}
      {confirmDialog}
    </Shell>
  )
}

function Shell({ title, who, onChangeWho, onLogout, logoutMessage, pill, children }) {
  return (
    <div className="min-h-screen bg-canvas">
      <header className="sticky top-0 z-30 border-b border-hairline bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-xl items-center gap-3 px-4">
          <p className="flex-1 min-w-0 truncate font-display text-[19px] font-bold leading-tight text-ink">{title}</p>
          <LogoutButton onLogout={onLogout} {...(logoutMessage ? { message: logoutMessage } : {})} />
        </div>
        {(who || pill) && (
          <div className="mx-auto flex max-w-xl items-center gap-2 px-4 pb-2">
            {who && (
              <p className="flex-1 min-w-0 truncate text-[13px] text-ink-2">
                Estás como <b className="text-ink">{titleName(who)}</b> ·{' '}
                <button type="button" onClick={onChangeWho} className="font-semibold text-accent">
                  Cambiar
                </button>
              </p>
            )}
            {pill}
          </div>
        )}
      </header>
      <main className="mx-auto max-w-xl space-y-3 px-4 py-4 pb-24">{children}</main>
    </div>
  )
}

// La primera vez en cada celular: quién lo usa (así se sabe quién entregó cada carro)
function WhoScreen({ server, onPick, onLogout }) {
  const names = [
    ...new Set([server?.point?.managerName, ...(server?.people ?? []).map((p) => p.name)].filter(Boolean).map((n) => titleName(n))),
  ]
  const [choice, setChoice] = useState(names.length ? '' : 'other')
  const [other, setOther] = useState('')
  const name = choice === 'other' ? other.trim() : choice
  return (
    <Shell title={server?.point?.name ?? 'Punto de transporte'} onLogout={onLogout}>
      <div className="space-y-1">
        <h1 className="font-display text-[24px] font-bold text-ink">¿Quién usa este celular?</h1>
        <p className="text-[14px] leading-relaxed text-ink-2">
          Así sabemos quién entregó cada carro. Te lo preguntamos una sola vez en este celular.
        </p>
      </div>
      <fieldset className="space-y-2">
        <legend className="sr-only">Quién eres</legend>
        {names.map((n) => (
          <label
            key={n}
            className={`flex min-h-[56px] items-center gap-3 rounded-card border px-3.5 ${choice === n ? 'border-2 border-accent bg-accent/5' : 'border-hairline bg-surface'}`}
          >
            <input type="radio" name="who" checked={choice === n} onChange={() => setChoice(n)} className="h-5 w-5 accent-accent" />
            <span className="flex-1">
              <b className="block text-[15px] text-ink">{n}</b>
              {fold(n) === fold(server?.point?.managerName) && <span className="text-[12px] text-ink-2">Encargado del punto</span>}
            </span>
          </label>
        ))}
        <div
          className={`space-y-2.5 rounded-card border px-3.5 py-3 ${choice === 'other' ? 'border-2 border-accent bg-accent/5' : 'border-hairline bg-surface'}`}
        >
          <label className="flex items-center gap-3">
            <input
              type="radio"
              name="who"
              checked={choice === 'other'}
              onChange={() => setChoice('other')}
              className="h-5 w-5 accent-accent"
            />
            <b className="text-[15px] text-ink">Soy otra persona</b>
          </label>
          {choice === 'other' && (
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
              Tu nombre
              <input
                type="text"
                value={other}
                onChange={(e) => setOther(e.target.value)}
                autoComplete="name"
                autoFocus
                className={inputClass}
              />
            </label>
          )}
        </div>
      </fieldset>
      <button type="button" disabled={name.length < 3} onClick={() => onPick(name)} className={`${primaryButton} w-full min-h-[52px]`}>
        Empezar
      </button>
      <p className="text-center text-[12px] leading-relaxed text-ink-2">
        Varias personas pueden anotar con este usuario, cada una en su celular. Lo que anota cada una lo ven todas al instante.
      </p>
    </Shell>
  )
}

// Entregar un carro: líder, placa y una foto (normalmente del carro)
function DeliverSheet({ view, data, waiting, confirm, onClose, onDeliver }) {
  const [query, setQuery] = useState('')
  const [leader, setLeader] = useState(null)
  const [manual, setManual] = useState(false)
  const [manualName, setManualName] = useState('')
  const [manualCoord, setManualCoord] = useState('')
  const [others, setOthers] = useState(null)
  const [plate, setPlate] = useState(waiting ? plateLabel(waiting.plate) : '')
  const [photo, setPhoto] = useState(null)
  const [preparing, setPreparing] = useState(false)
  // El conductor y su celular, siempre (punto 82): se llenan solos con lo anotado al llegar o con la lista de
  // recomendados, y se pueden corregir
  const [typedName, setTypedName] = useState(null)
  const [typedPhone, setTypedPhone] = useState(null)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef(null)
  useEffect(() => () => photo?.url && URL.revokeObjectURL(photo.url), [photo])

  const coords = useMemo(() => new Map(view.coordinators.map((c) => [c.cedula, c])), [view.coordinators])
  const results = useMemo(
    () =>
      searchLeaders(data?.leaders ?? [], query).map(([cedula, name, coordinatorCedula]) => ({
        cedula,
        name,
        coordinatorCedula,
        coordinator: coords.get(coordinatorCedula),
      })),
    [data?.leaders, query, coords],
  )
  const normalized = normalizePlate(plate)
  const [seen, setSeen] = useState(null)
  useEffect(() => {
    if (!normalized || !navigator.onLine) return undefined
    let alive = true
    const t = setTimeout(() => {
      api
        .get('/transport/point/plate', { params: { plate: normalized } })
        .then((r) => alive && setSeen(r.data))
        .catch(() => undefined)
    }, 400)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [normalized])
  const alreadyToday = seen?.plate === normalized ? seen.delivered : []
  const trusted = normalized ? (data?.trusted ?? []).find((t) => t[0] === normalized) : null
  const waitingHere = normalized && !waiting ? view.waiting.find((w) => w.plate === normalized) : null
  // Lo que se sabe del conductor de esta placa: lo de la llegada o lo de la lista de recomendados
  const knownName = (waiting ?? waitingHere)?.driverName ?? trusted?.[1] ?? ''
  const knownPhone = (waiting ?? waitingHere)?.driverPhone ?? trusted?.[2] ?? ''
  // Hasta que lo escriban, lo que se sabe; después, lo que escribieron
  const driverName = typedName ?? (knownName ? titleName(knownName) : '')
  const driverPhone = typedPhone ?? knownPhone
  const driverTouched = typedName !== null || typedPhone !== null
  const phoneDigits = driverPhone.replace(/\D/g, '')
  const driverOk = driverName.trim().length >= 3 && phoneDigits.length >= 7 && phoneDigits.length <= 10
  // Una placa es para un solo líder en el día (punto 82): con señal se sabe antes de entregar
  const chosen = manual
    ? manualName.trim().length >= 3 && manualCoord
      ? { cedula: null, name: manualName.trim().toUpperCase(), coordinatorCedula: manualCoord, coordinator: coords.get(manualCoord) }
      : null
    : leader
  const taken = alreadyToday[0] ?? null
  const ready = chosen && normalized && !taken && driverOk && photo && !busy

  async function searchOthers() {
    try {
      setOthers((await api.get('/transport/point/other-leaders', { params: { q: query } })).data.leaders)
    } catch (err) {
      showError(isUnreachable(err) ? 'Sin señal: busca por su nombre en la lista o anota su nombre' : 'No se pudo buscar', err)
    }
  }

  async function takePhoto(file) {
    if (!file) return
    setPreparing(true)
    try {
      const prepared = await preparePhoto(file)
      setPhoto({ ...prepared, url: URL.createObjectURL(prepared.photo) })
    } catch (err) {
      showError('No se pudo usar la foto', err)
    } finally {
      setPreparing(false)
    }
  }

  async function submit() {
    if (!ready) return
    const c = chosen.coordinator
    let note = null
    if (!c) {
      const ok = await confirm({
        title: `${titleName(chosen.name)} es de otro coordinador`,
        message: `Su coordinador${chosen.coordinatorName ? `, ${titleName(chosen.coordinatorName)},` : ''} no tiene carros en este punto. Si se lo entregas, queda como «de más».`,
        confirmLabel: 'Entregar igual',
      })
      if (!ok) return
      note = 'Su coordinador no tiene carros en este punto'
    } else if (c.delivered >= c.cars) {
      const ok = await confirm({
        title: `${titleName(c.name)} ya tiene sus ${c.cars}`,
        message: 'Ese coordinador ya completó sus carros en este punto. Si se lo entregas, queda como «de más» y el admin lo ve.',
        confirmLabel: 'Entregar igual',
      })
      if (!ok) return
    }
    setBusy(true)
    const id = newClientId()
    await onDeliver({
      id,
      kind: 'delivery',
      path: '/transport/point/deliveries',
      photo: { photo: photo.photo, thumb: photo.thumb },
      body: {
        clientId: id,
        plate: normalized,
        leaderCedula: chosen.cedula ?? undefined,
        leaderName: chosen.cedula ? undefined : chosen.name,
        coordinatorCedula: chosen.coordinatorCedula,
        leaderDisplay: chosen.name,
        driverName: driverName.trim(),
        driverPhone: phoneDigits,
        note: note ?? undefined,
        // El carro que esperaba, solo si es de esta placa (si la cambiaron, se busca el de la placa nueva; hallazgo n.º 93)
        waitingClientId:
          (waiting && waiting.plate === normalized ? waiting.clientId : view.waiting.find((w) => w.plate === normalized)?.clientId) ?? undefined,
        confirm: true,
        at: new Date().toISOString(),
      },
    })
  }

  return (
    <Sheet title="Entregar carro" onClose={onClose}>
      <div className="space-y-4">
        <section aria-label="1. Líder" className="space-y-1.5">
          <p className="text-[13px] font-bold text-accent">1 · ¿Qué líder llegó?</p>
          {chosen && !manual ? (
            <LeaderCard leader={chosen} onChange={() => setLeader(null)} />
          ) : manual ? (
            <div className="space-y-2 rounded-card-sm border border-hairline p-3">
              <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
                Su nombre
                <input type="text" value={manualName} onChange={(e) => setManualName(e.target.value)} className={inputClass} />
              </label>
              <p className="text-[13px] font-semibold text-ink">¿De qué coordinador es?</p>
              <div className="flex flex-wrap gap-1.5">
                {view.coordinators.map((c) => (
                  <button
                    key={c.cedula}
                    type="button"
                    aria-pressed={manualCoord === c.cedula}
                    onClick={() => setManualCoord(c.cedula)}
                    className={`min-h-[40px] rounded-full px-3 text-[14px] ${manualCoord === c.cedula ? 'bg-accent font-semibold text-white' : 'border border-hairline bg-surface text-ink'}`}
                  >
                    {titleName(c.name)}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setManual(false)} className="text-[13px] font-semibold text-accent">
                Volver a buscar
              </button>
            </div>
          ) : (
            <>
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setOthers(null)
                }}
                placeholder="Nombre o cédula del líder"
                aria-label="Buscar líder por nombre o cédula"
                autoFocus
                className={`${inputClass} h-12 text-[16px]`}
              />
              {results.length > 0 && (
                <ul className="max-h-64 divide-y divide-hairline overflow-y-auto rounded-card-sm border border-hairline">
                  {results.map((r) => (
                    <li key={r.cedula}>
                      <button
                        type="button"
                        onClick={() => setLeader(r)}
                        className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-field"
                      >
                        <span
                          aria-hidden="true"
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent/10 text-[12px] font-bold text-accent"
                        >
                          {initials(r.name)}
                        </span>
                        <span className="flex-1 min-w-0">
                          <b className="block truncate text-[15px] text-ink">{titleName(r.name)}</b>
                          <span className="text-[12px] text-ink-2">
                            de {titleName(r.coordinator?.name ?? '')} · {cedulaTail(r.cedula)}
                            {r.coordinator && ` · le quedan ${r.coordinator.remaining}`}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {query.trim().length >= 3 && results.length === 0 && (
                <div className="space-y-2 rounded-card-sm bg-field p-3 text-[13px] text-ink">
                  <p>No está entre los líderes de los coordinadores de este punto.</p>
                  {others === null ? (
                    <button type="button" onClick={searchOthers} className="font-semibold text-accent">
                      Buscar en toda la campaña (con señal)
                    </button>
                  ) : others.length === 0 ? (
                    <p className="text-ink-2">Tampoco está en la campaña.</p>
                  ) : (
                    <ul className="divide-y divide-hairline rounded-card-sm border border-hairline bg-surface">
                      {others.map((o) => (
                        <li key={o.cedula}>
                          <button
                            type="button"
                            onClick={() => setLeader({ ...o, coordinator: coords.get(o.coordinatorCedula) })}
                            className="w-full px-3 py-2 text-left"
                          >
                            <b className="block text-[14px]">{titleName(o.name)}</b>
                            <span className="text-[12px] text-ink-2">de {titleName(o.coordinatorName ?? '')} · no tiene carros aquí</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <button type="button" onClick={() => setManual(true)} className="block font-semibold text-accent">
                    No lo encuentro: anotar su nombre
                  </button>
                </div>
              )}
              {!query && (
                <p className="text-[12px] text-ink-2">Salen los líderes de {view.coordinators.map((c) => titleName(c.name)).join(', ')}.</p>
              )}
            </>
          )}
        </section>

        <section aria-label="2. Placa" className="space-y-1.5">
          <label htmlFor="deliver-plate" className="text-[13px] font-bold text-accent">
            2 · Placa del carro
          </label>
          <div className="flex items-center gap-3">
            <input
              id="deliver-plate"
              type="text"
              value={plate}
              onChange={(e) => setPlate(plateTyping(e.target.value))}
              autoCapitalize="characters"
              autoComplete="off"
              placeholder="ABC 123"
              className="h-12 w-40 rounded-lg border-2 border-[#121212] bg-[#F5C518] px-3 text-[20px] font-bold tracking-wider text-[#121212] placeholder:text-[#121212]/40"
            />
            {normalized && (
              <span className="flex-1 text-[13px] leading-snug">
                <b className="block">{trusted ? recommendedBy(trusted) : 'Carro de la empresa'}</b>
                <span className="text-ink-2">
                  {trusted
                    ? `Conductor: ${titleName(trusted[1])}`
                    : waiting || waitingHere
                      ? `Es el que esperaba desde las ${timeLabel((waiting ?? waitingHere).arrivedAt)}`
                      : 'No está en la lista de recomendados'}
                </span>
              </span>
            )}
          </div>
          {taken && (
            <p role="alert" className="rounded-card-sm bg-bad/10 px-3 py-2 text-[13px] text-bad">
              <b>Esta placa ya se entregó hoy</b> a {titleName(taken.leaderName ?? 'otro líder')} a las {timeLabel(taken.deliveredAt)}
              {taken.here ? ' en este punto' : taken.pointName ? ` en ${taken.pointName}` : ' en otro punto'}. Una placa es para un solo
              líder en el día. Si fue un error, pídele al admin que la deshaga.
            </p>
          )}
        </section>

        <section aria-label="3. Foto" className="space-y-1.5">
          <p className="text-[13px] font-bold text-accent">3 · Foto del carro</p>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => takePhoto(e.target.files?.[0])}
          />
          {photo ? (
            <div className="relative overflow-hidden rounded-card-sm">
              <img src={photo.url} alt="Foto del carro" className="h-44 w-full object-cover" />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="absolute bottom-2 right-2 min-h-[36px] rounded-full bg-surface px-3 text-[13px] font-semibold text-ink shadow"
              >
                Repetir
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={preparing}
              onClick={() => fileRef.current?.click()}
              className="flex h-28 w-full flex-col items-center justify-center gap-1 rounded-card-sm border-2 border-dashed border-hairline bg-field text-[15px] font-semibold text-ink"
            >
              {preparing ? 'Preparando la foto…' : 'Tomar foto del carro'}
              <span className="text-[12px] font-normal text-ink-2">Que se vea la placa</span>
            </button>
          )}
        </section>

        <section aria-label="4. Conductor" className="space-y-1.5">
          <p className="text-[13px] font-bold text-accent">4 · Conductor</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
              Nombre
              <input
                type="text"
                value={driverName}
                onChange={(e) => setTypedName(e.target.value)}
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
              Celular
              <input
                type="tel"
                inputMode="tel"
                value={driverPhone}
                onChange={(e) => setTypedPhone(e.target.value)}
                className={inputClass}
              />
            </label>
          </div>
          {knownName && !driverTouched && (
            <p className="text-[12px] text-ink-2">{(waiting ?? waitingHere)?.driverName ? 'Lo que se anotó al llegar.' : 'De la lista de recomendados.'} Si cambió, corrígelo.</p>
          )}
        </section>

        <button
          type="button"
          disabled={!ready}
          onClick={submit}
          className="flex min-h-[56px] w-full items-center justify-center rounded-card bg-[#1B6E33] text-[18px] font-bold text-white disabled:opacity-40"
        >
          {busy ? 'Guardando…' : chosen ? `Entregar a ${titleName(chosen.name).split(' ')[0]}` : 'Entregar'}
        </button>
        {!ready && !busy && (
          <p className="text-center text-[12px] text-ink-2">
            {!chosen
              ? 'Escoge el líder.'
              : !normalized
                ? 'Escribe la placa: 3 letras y 3 números.'
                : taken
                  ? 'Esa placa ya salió hoy con otro líder.'
                  : !photo
                    ? 'Toma la foto del carro.'
                    : !driverOk
                      ? 'Escribe el nombre del conductor y su celular (10 números).'
                      : ''}
          </p>
        )}
        <p className="text-center text-[12px] text-ink-2">
          Llena los 2 volantes como siempre. Sin señal, se guarda en el celular y sube después.
        </p>
      </div>
    </Sheet>
  )
}

function LeaderCard({ leader, onChange }) {
  const c = leader.coordinator
  const full = c && c.delivered >= c.cars
  return (
    <div className="flex items-center gap-3 rounded-card-sm border-2 border-accent bg-accent/5 px-3 py-2.5">
      <span
        aria-hidden="true"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent/15 text-[13px] font-bold text-accent"
      >
        {initials(leader.name)}
      </span>
      <span className="flex-1 min-w-0">
        <b className="block truncate text-[16px] text-ink">{titleName(leader.name)}</b>
        <span className="block text-[12px] text-ink-2">
          {c ? `Líder de ${titleName(c.name)}` : `De ${titleName(leader.coordinatorName ?? 'otro coordinador')}`}
          {leader.cedula ? ` · ${cedulaTail(leader.cedula)}` : ''}
        </span>
        <span className={`block text-[12px] font-semibold ${!c || full ? 'text-[#8A4B00]' : 'text-[#1B6E33]'}`}>
          {!c
            ? 'Su coordinador no tiene carros en este punto'
            : full
              ? `${titleName(c.name)} ya tiene sus ${c.cars}`
              : `A ${titleName(c.name).split(' ')[0]} le quedan ${c.remaining} de ${c.cars}`}
        </span>
      </span>
      <button type="button" onClick={onChange} className="min-h-[44px] px-2 text-[13px] font-semibold text-accent">
        Cambiar
      </button>
    </div>
  )
}

// Un carro que llega antes que su líder: queda esperando
// Una placa de la lista de recomendados (ver docs/adr/0017): [placa, conductor, celular, quién lo recomendó ('' = la campaña)]
const recommendedBy = (t) => (t[3] ? `Recomendado por ${titleName(t[3])}` : 'Recomendado por la campaña')

function ArrivedSheet({ trusted, onClose, onSave }) {
  const [plate, setPlate] = useState('')
  const [driverName, setDriverName] = useState('')
  const [driverPhone, setDriverPhone] = useState('')
  const normalized = normalizePlate(plate)
  const known = normalized ? (trusted ?? []).find((t) => t[0] === normalized) : null
  return (
    <Sheet title="Llegó un carro" subtitle="Queda esperando a su líder" onClose={onClose}>
      <div className="space-y-3">
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
          Placa
          <input
            type="text"
            value={plate}
            onChange={(e) => setPlate(plateTyping(e.target.value))}
            autoCapitalize="characters"
            autoComplete="off"
            autoFocus
            placeholder="ABC 123"
            className="h-12 w-40 rounded-lg border-2 border-[#121212] bg-[#F5C518] px-3 text-[20px] font-bold tracking-wider text-[#121212] placeholder:text-[#121212]/40"
          />
        </label>
        {known ? (
          <p className="rounded-card-sm bg-ok/10 px-3 py-2 text-[13px] text-ink">
            <b>{recommendedBy(known)}:</b> {titleName(known[1])} {known[2] ? `· ${phoneLabel(known[2])}` : ''}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
              Conductor (opcional)
              <input type="text" value={driverName} onChange={(e) => setDriverName(e.target.value)} className={inputClass} />
            </label>
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
              Celular (opcional)
              <input
                type="tel"
                inputMode="tel"
                value={driverPhone}
                onChange={(e) => setDriverPhone(e.target.value)}
                className={inputClass}
              />
            </label>
          </div>
        )}
        <button
          type="button"
          disabled={!normalized}
          onClick={() => onSave({ plate: normalized, driverName: driverName || undefined, driverPhone: driverPhone || undefined })}
          className={`${primaryButton} w-full min-h-[52px]`}
        >
          Anotar: queda esperando líder
        </button>
        <p className="text-center text-[12px] text-ink-2">Cuando llegue su líder, tócalo en «Esperando líder» y entrégalo con la foto.</p>
      </div>
    </Sheet>
  )
}

// «Necesito más carros»: le llega al admin al instante
function RequestSheet({ coordinators, onClose, onSend }) {
  const [howMany, setHowMany] = useState(null)
  const [coordinator, setCoordinator] = useState(null)
  const [note, setNote] = useState('')
  return (
    <Sheet
      title="¿Necesitas más carros?"
      subtitle="Le avisamos al admin al instante, también como notificación en su celular"
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <span className="flex-1 text-[15px] font-semibold text-ink">
            ¿Cuántos te faltan?
            <span className="block text-[12px] font-normal text-ink-2">Si no sabes, déjalo así</span>
          </span>
          <div role="group" aria-label="Cuántos carros" className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Uno menos"
              onClick={() => setHowMany((n) => (n && n > 1 ? n - 1 : null))}
              className="h-11 w-11 rounded-xl border border-hairline bg-surface text-[20px]"
            >
              −
            </button>
            <b className="w-12 text-center text-[20px]">{howMany ?? 'No sé'}</b>
            <button
              type="button"
              aria-label="Uno más"
              onClick={() => setHowMany((n) => Math.min(99, (n ?? 0) + 1))}
              className="h-11 w-11 rounded-xl border border-hairline bg-surface text-[20px]"
            >
              +
            </button>
          </div>
        </div>
        <div className="space-y-1.5">
          <p className="text-[15px] font-semibold text-ink">
            ¿De quién son los líderes que esperan? <span className="text-[12px] font-normal text-ink-2">(opcional)</span>
          </p>
          <div className="flex flex-wrap gap-1.5">
            {[...coordinators.map((c) => [c.cedula, titleName(c.name)]), [null, 'De varios']].map(([id, label]) => (
              <button
                key={id ?? 'varios'}
                type="button"
                aria-pressed={coordinator === id}
                onClick={() => setCoordinator(id)}
                className={`min-h-[40px] rounded-full px-3 text-[14px] ${coordinator === id ? 'bg-accent font-semibold text-white' : 'border border-hairline bg-surface text-ink'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <label className="flex flex-col gap-1 text-[15px] font-semibold text-ink">
          <span>
            Nota <span className="text-[12px] font-normal text-ink-2">(opcional)</span>
          </span>
          <textarea
            rows={2}
            value={note}
            maxLength={300}
            onChange={(e) => setNote(e.target.value)}
            className="w-full resize-none rounded-card-sm border border-hairline px-3 py-2 text-[15px] font-normal"
          />
        </label>
        <button
          type="button"
          onClick={() =>
            onSend({ howMany: howMany ?? undefined, coordinatorCedula: coordinator ?? undefined, note: note.trim() || undefined })
          }
          className="flex min-h-[54px] w-full items-center justify-center rounded-card bg-bad text-[17px] font-bold text-white"
        >
          Avisar: necesito {howMany ? carsText(howMany) : 'carros'}
        </button>
      </div>
    </Sheet>
  )
}

// «Avisarme cuando el admin responda», aunque EVE esté cerrada
function PushRow() {
  const [state, setState] = useState(null)
  useEffect(() => {
    pushState().then(setState)
  }, [])
  if (state !== 'off' && state !== 'on') return null
  return (
    <p className="text-center text-[12px] text-ink-2">
      {state === 'on' ? (
        PUSH_TEXT.on
      ) : (
        <button
          type="button"
          onClick={() =>
            enablePush()
              .then(setState)
              .catch((err) => showError('No se pudieron activar los avisos', err))
          }
          className="font-semibold text-accent"
        >
          Avisarme cuando el admin responda, aunque tenga la app cerrada
        </button>
      )}
    </p>
  )
}
