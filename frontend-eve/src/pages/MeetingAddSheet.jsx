import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import MeetingGroupsPicker from './MeetingGroupsPicker.jsx'
import { EMPTY_GROUPS, addPreviewText, groupsForServer, hasGroups } from '../utils/notebook.js'

// «+ Agregar» al pasar lista: lo que faltó, igual que al crear la reunión. Una
// persona de EVE que llegó (entra con chulito), alguien que no está en EVE
// (sirve sin señal) o grupos: líderes de uno o varios coordinadores,
// coordinadores (todos o algunos) o la lista de otra reunión. Antes de agregar
// dice cuántos entran y cuántos ya estaban; los chulitos no cambian.
export default function MeetingAddSheet({ meetingId, inList, online, onPerson, onGuest, onAdded, onClose }) {
  const [groups, setGroups] = useState(EMPTY_GROUPS)
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const chosen = hasGroups(groups)

  useEffect(() => {
    if (!chosen || !online) return undefined
    let cancelled = false
    const timer = setTimeout(() => {
      api
        .post(`/notebook/meetings/${meetingId}/add-groups/preview`, { groups: groupsForServer(groups) })
        .then((res) => !cancelled && setPreview({ ...res.data, error: '', for: groups }))
        .catch((err) => !cancelled && setPreview({ error: err.response?.data?.message || 'No se pudo contar.', for: groups }))
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [groups, chosen, online, meetingId])

  const current = preview?.for === groups ? preview : null

  async function add() {
    setBusy(true)
    setError('')
    try {
      const res = await api.post(`/notebook/meetings/${meetingId}/add-groups`, { groups: groupsForServer(groups) })
      onAdded(res.data)
    } catch (err) {
      setBusy(false)
      setError(
        navigator.onLine === false
          ? 'Sin señal: para agregar grupos hace falta conexión.'
          : err.response?.data?.message || 'No se pudo agregar. Intenta de nuevo.',
      )
    }
  }

  const option =
    'w-full text-left min-h-14 px-3.5 py-2 rounded-card-sm border border-hairline bg-surface hover:bg-field disabled:opacity-50'

  return (
    <Sheet title="Agregar a la lista" subtitle="Igual que al crear la reunión. Tus chulitos no cambian." onClose={onClose} wide>
      <div className="space-y-4">
        {!online && (
          <p className="rounded-card-sm bg-warn/15 text-ink px-3 py-2 text-[13px]">
            Sin señal: solo puedes anotar a alguien que no está en la campaña. Para buscar en la campaña y agregar grupos hace falta conexión.
          </p>
        )}
        <div className="grid sm:grid-cols-2 gap-2">
          <button type="button" onClick={onPerson} disabled={!online} className={option}>
            <span className="block text-[15px] font-semibold text-ink">Una persona de la campaña</span>
            <span className="block text-[12px] text-ink-2">Un líder, coordinador o afiliado que llegó: entra con chulito.</span>
          </button>
          <button type="button" onClick={onGuest} className={option}>
            <span className="block text-[15px] font-semibold text-ink">Alguien que no está en la campaña</span>
            <span className="block text-[12px] text-ink-2">Con su nombre y celular. Sirve sin señal.</span>
          </button>
        </div>

        <section aria-labelledby="add-groups" className="space-y-2">
          <h4 id="add-groups" className="text-[15px] font-semibold text-ink">
            O un grupo
          </h4>
          <MeetingGroupsPicker
            groups={groups}
            onChange={setGroups}
            buttons={['leadersOf', 'coordinators', 'copy']}
            inList={inList}
            notMeeting={meetingId}
            disabled={!online}
          />
        </section>

        {chosen && (
          <div className="sticky bottom-0 -mx-5 px-5 pt-3 pb-1 bg-surface border-t border-hairline space-y-2">
            <p
              role="status"
              className={`rounded-card-sm px-3 py-2 text-[14px] ${current?.total > 0 ? 'bg-ok/10 text-ink' : 'bg-field text-ink'}`}
            >
              {!current ? (
                <span className="text-ink-2">Contando…</span>
              ) : current.error ? (
                <span className="text-bad">{current.error}</span>
              ) : (
                <>
                  <strong className="block font-semibold">{addPreviewText(current)}</strong>
                  {current.already > 0 && current.total > 0 && (
                    <span className="block text-[13px]">
                      {current.already === 1
                        ? '1 ya estaba en la lista'
                        : `${current.already.toLocaleString('es-CO')} ya estaban en la lista`}
                      : no se repiten.
                    </span>
                  )}
                  {current.total > 0 && <span className="block text-[13px] text-ink-2">Entran sin chulito, en su grupo.</span>}
                </>
              )}
            </p>
            {error && (
              <p role="alert" className="text-[14px] text-bad">
                {error}
              </p>
            )}
            <button
              type="button"
              onClick={add}
              disabled={busy || !online || !current || !!current.error || current.total === 0}
              className="w-full h-12 rounded-full bg-accent text-white text-[16px] font-semibold hover:bg-accent-hover disabled:opacity-60"
            >
              {busy
                ? 'Agregando…'
                : current?.total > 0
                  ? `Agregar ${current.total.toLocaleString('es-CO')} a la lista`
                  : 'Agregar a la lista'}
            </button>
          </div>
        )}
      </div>
    </Sheet>
  )
}
