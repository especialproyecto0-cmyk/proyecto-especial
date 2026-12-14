import { useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { showError } from '../utils/notice.js'
import { carsText, cedulaLabel, dateTimeLabel, dayLabel, phoneLabel, titleName } from '../utils/transport.js'
import { Plate, primaryButton } from './transportUi.jsx'
import { TrustedCarSheet } from './TransportTrustedTab.jsx'
import { Card, NoticeBox } from './FieldUi.jsx'
import { useWords } from '../utils/words.js'

// El coordinador › Transporte (ver docs/adr/0002 y 0017): sus carros para el día
// de elecciones (el número y el punto los pone la campaña) y, si el admin lo
// habilitó, los carros que recomienda a la empresa: sin tope y sin restarse de
// su número. Hasta la fecha de cierre los recomienda, corrige y quita; después
// (o si el admin le quita el permiso) solo los ve.
export default function CoordinatorTransport({ data, onChanged }) {
  // Con las palabras neutras, «el programa» y «el día de la jornada» (punto 94, utils/words.js)
  const w = useWords()
  const [editing, setEditing] = useState(null)
  const [confirm, confirmDialog] = useConfirm()
  const open = data.settings.trustedOpen
  const canEdit = open && data.canRecommend

  async function remove(car) {
    const ok = await confirm({
      title: `Quitar ${car.plateLabel}`,
      message: `${titleName(car.driverName)} sale de la lista de carros recomendados.`,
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
      {data.cars > 0 && (
        <Card label={`Tus carros${data.settings.electionDay ? ` · ${dayLabel(data.settings.electionDay, { year: false })}` : ''}`}>
          <p className="-mt-1 flex flex-wrap items-baseline gap-x-2">
            <b className="font-display text-[30px] leading-tight text-ink">{carsText(data.cars)}</b>
            <span className="text-[14px] text-ink-2">
              {data.points
                .map((p) => (data.points.length > 1 ? `${p.cars} en ${p.name ?? 'sin punto'}` : `en ${p.name ?? 'un punto por definir'}`))
                .join(' y ')}
            </span>
          </p>
          <p className="mt-2 text-[12px] leading-relaxed text-ink-2">
            El número y el punto los define {w.campaign.the}. Ese día, {data.cars} de tus {w.leader.many} pueden ir al punto a buscar carro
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
        </Card>
      )}

      {(data.canRecommend || data.list.length > 0) && (
        <>
          <NoticeBox tone={canEdit ? 'ok' : 'info'} icon={canEdit ? '🚗' : '🔒'}>
            {!open ? (
              <>
                <b>La lista ya se cerró.</b> Si hace falta un cambio, habla con el admin.
              </>
            ) : !data.canRecommend ? (
              <>
                <b>Ya no puedes recomendar carros.</b> Los que recomendaste se quedan en la lista. Si hace falta un cambio, habla con el admin.
              </>
            ) : (
              <>
                <b className="block">
                  {data.settings.trustedClosesAt ? `Puedes recomendar hasta el ${dateTimeLabel(data.settings.trustedClosesAt)}` : 'Puedes recomendar carros'}
                </b>
                Recomiendas gente para que trabaje con la empresa. La empresa decide a qué punto va cada carro.
              </>
            )}
          </NoticeBox>

          <Card label={`Tus carros recomendados · ${data.list.length}`}>
          {data.list.length === 0 ? (
            <p className="text-[14px] text-ink-2">
              Todavía no recomiendas ninguno. Recomienda gente que quiera trabajar con la empresa el {w.electionDay.one}: anótala con la placa,
              el conductor, su cédula y su celular.
            </p>
          ) : (
            <ul className="-mx-4 -mb-4 divide-y divide-hairline border-t border-hairline">
              {data.list.map((c) => (
                <li key={c.id} className="flex flex-col gap-1.5 px-4 py-3">
                  {/* Si no caben en el celular, «Editar» y «Quitar» bajan a su línea: el nombre no se corta */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <Plate plate={c.plate} />
                    <span className="flex-1 min-w-[10rem]">
                      <b className="block truncate text-[14px] text-ink">{titleName(c.driverName)}</b>
                      {c.driverCedula && <span className="block text-[12px] text-ink-2">C.C. {cedulaLabel(c.driverCedula)}</span>}
                      <span className="block text-[12px] text-ink-2">{phoneLabel(c.driverPhone)}</span>
                    </span>
                    {canEdit && (
                      <span className="ml-auto flex gap-2">
                        <button
                          type="button"
                          onClick={() => setEditing(c)}
                          className="h-9 shrink-0 rounded-full border border-hairline bg-surface px-3 text-[13px] font-semibold text-accent hover:bg-field"
                          aria-label={`Editar el carro ${c.plateLabel}`}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => remove(c)}
                          className="h-9 shrink-0 rounded-full border border-hairline bg-surface px-3 text-[13px] font-semibold text-bad hover:bg-field"
                          aria-label={`Quitar el carro ${c.plateLabel}`}
                        >
                          Quitar
                        </button>
                      </span>
                    )}
                  </div>
                  {!c.driverCedula && (
                    <NoticeBox tone="warn" role="note">
                      <b>Falta la cédula del conductor.</b>
                      {canEdit ? ' Tócalo en «Editar» para ponerla: la empresa la necesita.' : ' La empresa la necesita: pásasela al admin.'}
                    </NoticeBox>
                  )}
                  {c.duplicate && (
                    <NoticeBox tone="warn" role="note">
                      Esta placa está dos veces en la lista. El admin decide con cuál se queda.
                    </NoticeBox>
                  )}
                </li>
              ))}
            </ul>
          )}
          </Card>

          {canEdit && (
            <>
              <button type="button" onClick={() => setEditing({})} className={`${primaryButton} w-full`}>
                + Recomendar un carro
              </button>
              <p className="text-center text-[12px] text-ink-2">
                Recomienda los que consigas: no tienen tope{data.cars > 0 ? ` ni se restan de tus ${data.cars}` : ''}.
              </p>
            </>
          )}
        </>
      )}

      {editing && (
        <TrustedCarSheet
          car={editing.id ? editing : null}
          title={editing.id ? `Corregir ${editing.plateLabel}` : 'Recomendar un carro'}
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
