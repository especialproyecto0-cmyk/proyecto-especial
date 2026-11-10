import { useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { showError } from '../utils/notice.js'
import { carsText, dateTimeLabel, dayLabel, phoneLabel, titleName } from '../utils/transport.js'
import { Plate, primaryButton } from './transportUi.jsx'
import { TrustedCarSheet } from './TransportTrustedTab.jsx'

// El coordinador › Transporte (ver docs/adr/0002): sus carros para el día de
// elecciones (el número y el punto los pone la campaña) y su inventario de
// carros de confianza, que cuentan dentro de su número. Hasta la fecha de
// cierre los anota, corrige y quita; después solo los ve.
export default function CoordinatorTransport({ data, onChanged }) {
  const [editing, setEditing] = useState(null)
  const [confirm, confirmDialog] = useConfirm()
  const open = data.settings.trustedOpen
  const trustedShare = data.cars ? Math.round((data.trusted * 100) / data.cars) : 0

  async function remove(car) {
    const ok = await confirm({
      title: `Quitar ${car.plateLabel}`,
      message: `${titleName(car.driverName)} sale de tu lista de carros de confianza. La empresa pone uno más en su lugar.`,
      confirmLabel: 'Quitar',
      danger: true,
    })
    if (!ok) return
    try {
      onChanged((await api.delete(`/transport/mine/trusted/${car.id}`)).data)
    } catch (err) {
      showError('No se pudo quitar', err)
    }
  }

  return (
    <div className="space-y-3">
      <section aria-label="Tus carros" className="rounded-card bg-surface p-4 shadow-card-sm">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-ink-2">
          Tus carros{data.settings.electionDay ? ` · ${dayLabel(data.settings.electionDay, { year: false })}` : ''}
        </p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
          <b className="font-display text-[30px] leading-tight text-ink">{carsText(data.cars)}</b>
          <span className="text-[14px] text-ink-2">
            {data.points
              .map((p) => (data.points.length > 1 ? `${p.cars} en ${p.name ?? 'sin punto'}` : `en ${p.name ?? 'un punto por definir'}`))
              .join(' y ')}
          </span>
        </p>
        <span aria-hidden="true" className="mt-2 flex h-2.5 gap-0.5 overflow-hidden rounded-full">
          <span className="bg-accent" style={{ width: `${trustedShare}%` }} />
          <span className="flex-1 bg-hairline" />
        </span>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink">
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-accent" />
            <b>{data.trusted}</b> de confianza
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-hairline" />
            <b>{data.company}</b> los pone la empresa
          </span>
        </div>
        <p className="mt-2 text-[12px] leading-relaxed text-ink-2">
          El número y el punto los define la campaña. Ese día, {data.cars} de tus líderes pueden ir al punto a buscar carro
          {data.points[0]?.deadline ? `, antes de las ${data.points[0].deadline}` : ''}. Avísales tú a cuáles.
        </p>
        {data.points.some((p) => p.address) && (
          <ul className="mt-2 space-y-1">
            {data.points
              .filter((p) => p.address)
              .map((p) => (
                <li key={p.pointId} className="text-[13px] text-ink">
                  📍 <b>{p.name}</b> · {[p.zone, p.address].filter(Boolean).join(' · ')}
                </li>
              ))}
          </ul>
        )}
      </section>

      <p
        role="status"
        className={`rounded-card-sm px-3 py-2.5 text-[13px] leading-relaxed ${open ? 'bg-accent/10 text-accent' : 'bg-field text-ink'}`}
      >
        {open ? (
          <>
            <b className="block">
              {data.settings.trustedClosesAt
                ? `Puedes anotar hasta el ${dateTimeLabel(data.settings.trustedClosesAt)}`
                : 'Puedes anotar tus carros de confianza'}
            </b>
            La campaña le pasa la lista a la empresa, y la empresa reparte todos los carros.
          </>
        ) : (
          <>
            <b>La lista ya se cerró.</b> Si hace falta un cambio, habla con el admin.
          </>
        )}
      </p>

      <h2 className="px-1 text-[12px] font-semibold uppercase tracking-wide text-ink-2">Tus carros de confianza · {data.trusted}</h2>
      {data.list.length === 0 ? (
        <p className="rounded-card bg-surface p-4 text-[14px] text-ink-2 shadow-card-sm">
          Todavía no anotas ninguno. Un carro de confianza es de alguien que quiere trabajar con la campaña: anótalo con su placa, el
          conductor y su celular.
        </p>
      ) : (
        <ul className="divide-y divide-hairline overflow-hidden rounded-card bg-surface shadow-card-sm">
          {data.list.map((c) => (
            <li key={c.id} className="flex flex-col gap-1.5 px-3 py-2.5">
              <div className="flex items-center gap-3">
                <Plate plate={c.plate} />
                <span className="flex-1 min-w-0">
                  <b className="block truncate text-[14px] text-ink">{titleName(c.driverName)}</b>
                  <span className="text-[12px] text-ink-2">{phoneLabel(c.driverPhone)}</span>
                </span>
                {open && (
                  <>
                    <button
                      type="button"
                      onClick={() => setEditing(c)}
                      className="min-h-[40px] px-1.5 text-[13px] font-semibold text-accent"
                      aria-label={`Editar el carro ${c.plateLabel}`}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(c)}
                      className="min-h-[40px] px-1.5 text-[13px] font-semibold text-bad"
                      aria-label={`Quitar el carro ${c.plateLabel}`}
                    >
                      Quitar
                    </button>
                  </>
                )}
              </div>
              {c.duplicate && (
                <span className="rounded-lg bg-warn/10 px-2 py-1.5 text-[12px] text-[#6B3A00]">
                  Otro coordinador también anotó esta placa. El admin decide con quién queda.
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {open && data.remaining > 0 && (
        <>
          <button type="button" onClick={() => setEditing({})} className={`${primaryButton} w-full`}>
            + Anotar carro de confianza
          </button>
          <p className="text-center text-[12px] text-ink-2">
            {data.remaining === 1 ? 'Te queda 1 por anotar' : `Te quedan ${data.remaining} por anotar`}, si consigues más.
          </p>
        </>
      )}
      {open && data.remaining === 0 && (
        <p className="text-center text-[13px] text-ink-2">Ya anotaste tus {data.cars} carros. Si consigues otro, habla con el admin.</p>
      )}

      {editing && (
        <TrustedCarSheet
          car={editing.id ? editing : null}
          title={editing.id ? `Corregir ${editing.plateLabel}` : 'Anotar carro de confianza'}
          note={
            !editing.id && (
              <p role="status" className="rounded-card-sm bg-accent/10 px-3 py-2 text-[13px] text-ink">
                <b className="block text-accent">Cuenta dentro de tus {carsText(data.cars)}</b>
                Con este tienes {data.trusted + 1} de confianza, y la empresa pone {Math.max(0, data.cars - data.trusted - 1)}.
              </p>
            )
          }
          onClose={() => setEditing(null)}
          onSave={async (body) => {
            const r = editing.id
              ? await api.patch(`/transport/mine/trusted/${editing.id}`, body)
              : await api.post('/transport/mine/trusted', body)
            onChanged(r.data)
            setEditing(null)
          }}
        />
      )}
      {confirmDialog}
    </div>
  )
}
