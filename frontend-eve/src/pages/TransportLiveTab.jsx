import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import useTransportStream from '../hooks/useTransportStream.js'
import { showError, showSuccess } from '../utils/notice.js'
import { PUSH_TEXT, disablePush, enablePush, pushState } from '../utils/webPush.js'
import { carsText, dayLabel, minutesLabel, phoneLabel, timeLabel, titleName } from '../utils/transport.js'
import { Card, Kpi, Plate, Progress, StateBadge, inputClass, primaryButton, secondaryButton } from './transportUi.jsx'

const QUICK_REPLIES = ['Van en camino', 'Ya se los pedimos a la empresa', 'Ya no hay más carros']

// Transporte › El día: cada punto en vivo (deben salir, entregados, esperando
// líder, sin llegar), los pedidos de carros con su respuesta y el detalle de
// cada punto con las fotos. Se actualiza solo al instante (useTransportStream).
export default function TransportLiveTab({ readOnly }) {
  const [data, setData] = useState(null)
  const [open, setOpen] = useState(null)
  const [replying, setReplying] = useState(null)
  const timer = useRef(null)

  const load = useCallback(() => {
    api
      .get('/transport/plan/live')
      .then((r) => setData(r.data))
      .catch((err) => showError('No se pudo cargar el día', err))
  }, [])
  useEffect(() => {
    load()
  }, [load])
  // Muchos avisos seguidos (varios carros a la vez) cargan una sola vez
  const refresh = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(load, 400)
  }, [load])
  useEffect(() => () => clearTimeout(timer.current), [])
  const [version, setVersion] = useState(0)
  useTransportStream('/transport/plan/live/stream', (e) => {
    refresh()
    if (e.pointId && e.pointId === open) setVersion((v) => v + 1)
  })

  if (!data) return <p className="text-[14px] text-ink-2">Cargando…</p>
  const { totals } = data
  const requests = data.points.filter((p) => p.state === 'request')
  const quiet = data.points.filter((p) => p.state === 'quiet')
  const point = open ? data.points.find((p) => p.pointId === open) : null

  return (
    <div className="space-y-4">
      {data.settings.practice && (
        <p role="status" className="rounded-card-sm bg-accent/10 px-4 py-2.5 text-[14px] text-ink">
          <b>Modo práctica.</b>{' '}
          {data.settings.electionDay
            ? `Lo que anoten los puntos antes del ${dayLabel(data.settings.electionDay, { year: false })} no cuenta: sirve para que el equipo aprenda.`
            : 'Pon el día de elecciones arriba. Mientras tanto, lo que anoten los puntos es de práctica.'}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi value={totals.need} label="deben salir hoy" />
        <Kpi
          value={totals.delivered}
          label="entregados a un líder"
          tone={totals.need && totals.delivered >= totals.need ? 'ok' : undefined}
        />
        <Kpi value={totals.waiting} label="en el punto, esperando líder" />
        <Kpi value={totals.missing} label="no han llegado al punto" tone={totals.missing > 0 ? 'warn' : undefined} />
      </div>

      {!readOnly && <PushCard />}

      {(requests.length > 0 || quiet.length > 0 || data.resolved.length > 0) && (
        <Card title="Avisos">
          <div className="space-y-2">
            {requests.map((p) => (
              <div key={p.pointId} className="flex flex-wrap items-center gap-3 rounded-card-sm border border-bad/30 bg-bad/10 px-3 py-2.5">
                <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full bg-bad" />
                <span className="flex-1 min-w-[220px] text-[14px]">
                  <b>
                    {p.name} pide {p.request.howMany ? carsText(p.request.howMany) : 'carros'}
                  </b>{' '}
                  · {timeLabel(p.request.createdAt)} · {titleName(p.request.requestedBy)}
                  {p.request.coordinatorName && ` · para líderes de ${titleName(p.request.coordinatorName)}`}
                  {p.request.note && <span className="block text-[13px] text-ink-2">«{p.request.note}»</span>}
                  {p.request.reply && (
                    <span className="block text-[13px] text-ink-2">
                      Respondiste «{p.request.reply}» a las {timeLabel(p.request.repliedAt)}
                    </span>
                  )}
                </span>
                {p.managerPhone && (
                  <a href={`tel:${p.managerPhone}`} className={secondaryButton}>
                    Llamar a {titleName(p.managerName ?? 'el encargado').split(' ')[0]}
                  </a>
                )}
                {!readOnly && (
                  <button type="button" onClick={() => setReplying(p)} className={primaryButton}>
                    Responder
                  </button>
                )}
              </div>
            ))}
            {quiet.map((p) => (
              <div
                key={p.pointId}
                className="flex flex-wrap items-center gap-3 border-t border-hairline px-1 py-2 text-[14px] first:border-t-0"
              >
                <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full bg-warn" />
                <span className="flex-1 min-w-[220px]">
                  <b>{p.name}</b> no entrega un carro hace {minutesLabel(p.quietMinutes)} · lleva {p.delivered} de {p.need}
                </span>
                {p.managerPhone && (
                  <a href={`tel:${p.managerPhone}`} className={secondaryButton}>
                    Llamar al punto
                  </a>
                )}
              </div>
            ))}
            {data.resolved.map((r) => (
              <div
                key={r.id}
                className="flex items-center gap-3 border-t border-hairline px-1 py-2 text-[14px] text-ink-2 first:border-t-0"
              >
                <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full bg-ok" />
                <span className="flex-1">
                  <b className="text-[#1B6E33]">{r.pointName} lo solucionó</b> · pidió a las {timeLabel(r.createdAt)} · «Ya se solucionó» a
                  las {timeLabel(r.resolvedAt)}
                  {r.resolvedBy && r.resolvedBy !== 'Avisó otra vez' && `, ${titleName(r.resolvedBy)}`}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card title="Cómo va cada punto">
        {data.points.length === 0 ? (
          <p className="text-[14px] text-ink-2">La campaña todavía no tiene puntos.</p>
        ) : (
          <>
            <ul className="-mx-4 -mb-4 divide-y divide-hairline sm:hidden">
              {data.points.map((p) => (
                <li key={p.pointId}>
                  <button type="button" onClick={() => setOpen(p.pointId)} className="w-full space-y-1.5 px-4 py-3 text-left">
                    <span className="flex items-start gap-2">
                      <span className="min-w-0 flex-1">
                        <b className="block text-[15px] text-ink">{p.name}</b>
                        {(p.address || p.zone) && (
                          <span className="block text-[12px] text-ink-2">{[p.address, p.zone].filter(Boolean).join(' · ')}</span>
                        )}
                      </span>
                      <StateBadge state={p.state}>
                        {p.state === 'request'
                          ? 'Pidió carros'
                          : p.state === 'quiet'
                            ? `Sin entregas ${minutesLabel(p.quietMinutes)}`
                            : undefined}
                      </StateBadge>
                    </span>
                    <Progress value={p.delivered} total={p.need} thin />
                    <span className="block text-[13px] text-ink-2">
                      <b className="text-ink">
                        {p.delivered} de {p.need}
                      </b>{' '}
                      entregados · {p.waiting} esperando ·{' '}
                      <span className={p.missing >= 5 ? 'font-semibold text-[#8A4B00]' : ''}>{p.missing} sin llegar</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="-mx-4 -mb-4 hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[760px] text-[14px]">
                <thead>
                  <tr className="bg-field text-left text-[12px] font-semibold text-ink-2">
                    <th className="px-4 py-2">Punto</th>
                    <th className="px-2 py-2">Deben</th>
                    <th className="px-2 py-2">Entregados</th>
                    <th className="px-2 py-2">Esperando líder</th>
                    <th className="px-2 py-2">Sin llegar</th>
                    <th className="px-2 py-2">Avance</th>
                    <th className="px-4 py-2">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {data.points.map((p) => (
                    <tr
                      key={p.pointId}
                      onClick={() => setOpen(p.pointId)}
                      className="cursor-pointer border-t border-hairline hover:bg-field/60"
                    >
                      <td className="px-4 py-2.5">
                        <button type="button" className="text-left font-semibold hover:underline">
                          {p.name}
                        </button>
                        {(p.address || p.zone) && (
                          <p className="text-[12px] text-ink-2">{[p.address, p.zone].filter(Boolean).join(' · ')}</p>
                        )}
                        <p className="text-[12px] text-ink-2">{p.managerName ? titleName(p.managerName) : 'Sin encargado'}</p>
                      </td>
                      <td className="px-2 py-2.5">{p.need}</td>
                      <td className="px-2 py-2.5 font-semibold">
                        {p.delivered}
                        {p.extra > 0 && <span className="ml-1 text-[12px] font-normal text-[#8A4B00]">({p.extra} de más)</span>}
                      </td>
                      <td className="px-2 py-2.5">{p.waiting}</td>
                      <td className={`px-2 py-2.5 ${p.missing >= 5 ? 'font-semibold text-[#8A4B00]' : ''}`}>{p.missing}</td>
                      <td className="px-2 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="w-20">
                            <Progress value={p.delivered} total={p.need} thin />
                          </span>
                          <span className="w-9 text-right text-[12px] text-ink-2">
                            {p.need ? `${Math.round((p.delivered * 100) / p.need)}%` : '—'}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <StateBadge state={p.state}>
                          {p.state === 'request'
                            ? `Pidió carros · ${timeLabel(p.request.createdAt)}`
                            : p.state === 'quiet'
                              ? `Sin entregas hace ${minutesLabel(p.quietMinutes)}`
                              : undefined}
                        </StateBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
      <p className="text-[13px] text-ink-2">«Sin llegar» = deben salir − entregados − esperando líder. Se actualiza solo, al instante.</p>

      {point && (
        <PointLiveSheet
          point={point}
          version={version}
          onClose={() => setOpen(null)}
          onReply={readOnly ? null : () => setReplying(point)}
          canUndo={!readOnly}
        />
      )}
      {replying && (
        <ReplySheet
          point={replying}
          onClose={() => setReplying(null)}
          onSent={() => {
            setReplying(null)
            load()
          }}
        />
      )}
    </div>
  )
}

// «Avisarme en este celular» (Web Push), para enterarse con EVE cerrada
function PushCard() {
  const [state, setState] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    pushState().then(setState)
  }, [])
  if (!state || state === 'off-server') return null
  async function toggle() {
    setBusy(true)
    try {
      setState(state === 'on' ? await disablePush() : await enablePush())
    } catch (err) {
      showError('No se pudieron activar los avisos', err)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-card bg-surface px-4 py-3 shadow-card-sm">
      <span className="flex-1 min-w-[220px] text-[14px]">
        <b className="block text-ink">{state === 'on' ? 'Avisos en este equipo: activados' : 'Avisarme en este equipo'}</b>
        <span className="text-ink-2">{PUSH_TEXT[state]}</span>
      </span>
      {(state === 'on' || state === 'off') && (
        <button type="button" disabled={busy} onClick={toggle} className={state === 'on' ? secondaryButton : primaryButton}>
          {busy ? 'Un momento…' : state === 'on' ? 'Apagar' : 'Activar avisos'}
        </button>
      )}
    </div>
  )
}

// El detalle de un punto: por coordinador, quién anota, los que esperan y las entregas con su foto
function PointLiveSheet({ point, version, onClose, onReply, canUndo }) {
  const [detail, setDetail] = useState(null)
  const [photo, setPhoto] = useState(null)
  const [undoing, setUndoing] = useState(null)
  const load = useCallback(() => {
    api
      .get(`/transport/plan/live/points/${point.pointId}`)
      .then((r) => setDetail(r.data))
      .catch((err) => showError('No se pudo cargar el punto', err))
  }, [point.pointId])
  useEffect(() => {
    load()
  }, [load, version, point.delivered, point.waiting])

  async function more() {
    const r = await api.get(`/transport/plan/live/points/${point.pointId}/deliveries`, {
      params: { offset: detail.deliveries.rows.length },
    })
    setDetail((d) => ({ ...d, deliveries: { ...r.data, rows: [...d.deliveries.rows, ...r.data.rows] } }))
  }

  return (
    <Sheet
      title={point.name}
      subtitle={`${point.delivered} de ${point.need} entregados · ${point.missing} sin llegar`}
      onClose={onClose}
      wide
    >
      {!detail ? (
        <p className="text-[14px] text-ink-2">Cargando…</p>
      ) : (
        <div className="space-y-4">
          <ul className="space-y-2">
            {detail.coordinators.map((c) => (
              <li key={c.cedula} className="grid grid-cols-[minmax(0,1fr)_110px_56px] items-center gap-3 text-[14px]">
                <span className="truncate">{titleName(c.name)}</span>
                <Progress value={c.delivered} total={c.cars} thin />
                <b className="text-right">
                  {c.delivered} de {c.cars}
                </b>
              </li>
            ))}
          </ul>
          {detail.people.length > 0 && (
            <p className="rounded-card-sm bg-field px-3 py-2 text-[13px] text-ink">
              <b>Anotan en el punto:</b> {detail.people.map(titleName).join(', ')}
            </p>
          )}
          {detail.waiting.length > 0 && (
            <div>
              <p className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-ink-2">Esperando líder · {detail.waiting.length}</p>
              <div className="flex flex-wrap gap-2">
                {detail.waiting.map((w) => (
                  <span key={w.id} className="flex items-center gap-1.5 text-[13px] text-ink-2">
                    <Plate plate={w.plate} /> desde las {timeLabel(w.arrivedAt)}
                  </span>
                ))}
              </div>
            </div>
          )}
          <div>
            <p className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-ink-2">Entregas · {detail.deliveries.total}</p>
            {detail.deliveries.rows.length === 0 ? (
              <p className="text-[14px] text-ink-2">Todavía ninguna.</p>
            ) : (
              <ul className="divide-y divide-hairline">
                {detail.deliveries.rows.map((d) => (
                  <li key={d.id} className="flex items-center gap-3 py-2">
                    {d.thumbUrl ? (
                      <button
                        type="button"
                        onClick={() => setPhoto(d)}
                        className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-field"
                        aria-label={`Ver la foto de ${d.plateLabel}`}
                      >
                        <img src={d.thumbUrl} alt="" className="h-full w-full object-cover" />
                      </button>
                    ) : (
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-field text-center text-[10px] leading-tight text-ink-2">
                        Sin foto
                      </span>
                    )}
                    <span className="flex-1 min-w-0 text-[14px]">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <Plate plate={d.plate} /> → <b className="truncate">{titleName(d.leaderName)}</b>
                        {d.extra && <span className="text-[12px] font-semibold text-[#8A4B00]">de más</span>}
                      </span>
                      <span className="block text-[12px] text-ink-2">
                        {[
                          d.coordinatorName && `de ${titleName(d.coordinatorName)}`,
                          timeLabel(d.deliveredAt),
                          d.deliveredBy && titleName(d.deliveredBy),
                          d.trusted && 'recomendado',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                        {d.note && ` · «${d.note}»`}
                      </span>
                    </span>
                    {canUndo && (
                      <button
                        type="button"
                        onClick={() => setUndoing(d)}
                        aria-label={`Deshacer la entrega de ${d.plateLabel} a ${titleName(d.leaderName)}`}
                        className="min-h-[36px] shrink-0 rounded-full border border-hairline px-3 text-[13px] font-semibold text-ink-2 hover:bg-field"
                      >
                        Deshacer
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {detail.deliveries.rows.length < detail.deliveries.total && (
              <button type="button" onClick={more} className={`${secondaryButton} mt-2`}>
                Ver más (van {detail.deliveries.rows.length} de {detail.deliveries.total})
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {detail.point.managerPhone && (
              <a href={`tel:${detail.point.managerPhone}`} className={primaryButton}>
                Llamar a {titleName(detail.point.managerName ?? 'el encargado').split(' ')[0]} · {phoneLabel(detail.point.managerPhone)}
              </a>
            )}
            {detail.request && onReply && (
              <button type="button" onClick={onReply} className={secondaryButton}>
                Responder el pedido
              </button>
            )}
          </div>
        </div>
      )}
      {undoing && (
        <UndoSheet
          delivery={undoing}
          pointName={point.name}
          onClose={() => setUndoing(null)}
          onDone={() => {
            setUndoing(null)
            load()
          }}
        />
      )}
      {photo && (
        <Sheet
          title={`${photo.plateLabel} → ${titleName(photo.leaderName)}`}
          subtitle={timeLabel(photo.deliveredAt)}
          onClose={() => setPhoto(null)}
          wide
          overFicha
        >
          {photo.photoUrl ? (
            <img src={photo.photoUrl} alt={`Foto del carro ${photo.plateLabel}`} className="w-full rounded-card-sm" />
          ) : (
            <p className="text-[14px] text-ink-2">La foto no se pudo cargar.</p>
          )}
        </Sheet>
      )}
    </Sheet>
  )
}

const UNDO_REASONS = ['Se entregó al líder equivocado', 'Se anotó la placa equivocada', 'El carro no se fue con ese líder']

// Deshacer una entrega a cualquier hora (el punto solo puede en los primeros 30 minutos; punto 82): el carro vuelve a
// «Esperando líder» en su punto y la placa queda libre. Con el motivo, que queda en el Historial.
function UndoSheet({ delivery, pointName, onClose, onDone }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  async function undo() {
    setBusy(true)
    try {
      await api.post(`/transport/plan/live/deliveries/${delivery.id}/undo`, { reason: reason.trim() })
      showSuccess(`La placa ${delivery.plateLabel} volvió a «Esperando líder» en ${pointName}`)
      onDone()
    } catch (err) {
      showError('No se pudo deshacer la entrega', err)
      setBusy(false)
    }
  }
  return (
    <Sheet
      title="Deshacer la entrega"
      subtitle={`${delivery.plateLabel} → ${titleName(delivery.leaderName)} · ${timeLabel(delivery.deliveredAt)}`}
      onClose={onClose}
      overFicha
    >
      <div className="space-y-3">
        <p className="text-[14px] text-ink">
          El carro vuelve a «Esperando líder» en {pointName}, con su placa, su conductor y su foto, y el punto lo puede entregar al
          líder que era. Queda en el Historial con tu nombre y el motivo.
        </p>
        <div className="flex flex-wrap gap-2">
          {UNDO_REASONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setReason(r)}
              className="rounded-full border border-hairline bg-surface px-3 py-1.5 text-[13px] text-ink"
            >
              {r}
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
          ¿Por qué se deshace?
          <input type="text" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} className={inputClass} />
        </label>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryButton}>
            Cancelar
          </button>
          <button
            type="button"
            disabled={busy || reason.trim().length < 3}
            onClick={undo}
            className="min-h-[44px] rounded-full bg-bad px-5 text-[15px] font-semibold text-white disabled:opacity-40"
          >
            {busy ? 'Deshaciendo…' : 'Deshacer la entrega'}
          </button>
        </div>
      </div>
    </Sheet>
  )
}

// Responder un pedido de carros: le llega al punto al instante
function ReplySheet({ point, onClose, onSent }) {
  const [text, setText] = useState(point.request?.reply ?? '')
  const [busy, setBusy] = useState(false)
  async function send(value) {
    setBusy(true)
    try {
      await api.post(`/transport/plan/live/requests/${point.request.id}/reply`, { text: value })
      showSuccess(`${point.name} ya ve tu respuesta`)
      onSent()
    } catch (err) {
      showError('No se pudo responder', err)
      setBusy(false)
    }
  }
  return (
    <Sheet
      title={`Responder a ${point.name}`}
      subtitle={point.request?.howMany ? `Pidió ${carsText(point.request.howMany)}` : 'Pidió carros'}
      onClose={onClose}
    >
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {QUICK_REPLIES.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => setText(point.request?.howMany && q === 'Van en camino' ? `Van ${point.request.howMany} en camino` : q)}
              className="rounded-full border border-hairline bg-surface px-3 py-1.5 text-[13px] text-ink"
            >
              {q}
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
          Tu respuesta
          <input type="text" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} className={inputClass} />
        </label>
        <button type="button" disabled={busy || !text.trim()} onClick={() => send(text)} className={`${primaryButton} w-full`}>
          {busy ? 'Enviando…' : 'Enviar al punto'}
        </button>
      </div>
    </Sheet>
  )
}
