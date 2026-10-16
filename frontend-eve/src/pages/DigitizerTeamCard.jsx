import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../api/axios.js'
import { cardKey, teamStatus } from '../utils/digitizers.js'
import DigitizerRequestSheet from './DigitizerRequestSheet.jsx'

const UNDO_MS = 8000

// Arriba de Cargas › Manual: invita al Admin a crear usuarios para que su
// equipo digite con él (o cuenta cómo va la solicitud, o lleva al equipo).
// La × la cierra en su cuenta (User.digitizerCardDismissed), así no vuelve ni
// desde otro celular; sale otra vez solo con noticias — una respuesta del
// Super Admin u otro cupo (ver cardKey). onOpenTeam lleva a la pestaña
// Digitadores, donde todo sigue a mano.
function DigitizerTeamCard({ onOpenTeam }) {
  const [overview, setOverview] = useState(null)
  const [asking, setAsking] = useState(false)
  const [justClosed, setJustClosed] = useState(false)
  const undoTimer = useRef(null)

  const load = useCallback(() => {
    api
      .get('/digitizers')
      .then((res) => setOverview(res.data))
      .catch(() => setOverview(null))
  }, [])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => () => clearTimeout(undoTimer.current), [])

  function remember(key) {
    setOverview((o) => ({ ...o, cardDismissed: key }))
    // Si no se pudo guardar, igual queda cerrada en esta pantalla
    api.post('/digitizers/card-dismissal', { key }).catch(() => {})
  }
  function close() {
    remember(cardKey(overview))
    setJustClosed(true)
    clearTimeout(undoTimer.current)
    undoTimer.current = setTimeout(() => setJustClosed(false), UNDO_MS)
  }
  function undo() {
    clearTimeout(undoTimer.current)
    setJustClosed(false)
    remember(null)
  }

  const status = teamStatus(overview)
  if (!status) return null

  if (overview.cardDismissed === cardKey(overview)) {
    if (!justClosed) return null
    return (
      <div
        role="status"
        className="mb-4 flex items-center gap-3 rounded-card border border-hairline bg-surface shadow-card-sm px-4 py-3 text-[14px] text-ink"
      >
        <p className="flex-1 min-w-0">
          Listo, no te lo mostramos más. Cuando lo necesites está en{' '}
          <button type="button" onClick={onOpenTeam} className="font-semibold text-accent">
            Cargas › Digitadores
          </button>
          .
        </p>
        <button type="button" onClick={undo} className="h-9 px-3 rounded-full font-semibold text-accent hover:bg-field shrink-0">
          Deshacer
        </button>
      </div>
    )
  }

  const button = 'h-10 px-4 rounded-card-sm text-[14px] font-semibold shrink-0'
  const users = (n) => (n === 1 ? '1 usuario' : `${n} usuarios`)
  return (
    <section
      aria-label="Usuarios de digitación"
      className="relative mb-4 rounded-card border border-accent/20 bg-gradient-to-br from-accent/5 to-purple-50 p-4"
    >
      <button
        type="button"
        onClick={close}
        aria-label="Cerrar"
        className="absolute top-2 right-2 w-9 h-9 rounded-full text-ink-2 text-xl leading-none hover:bg-surface/70"
      >
        ×
      </button>
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 pr-8 sm:pr-10">
        <span
          aria-hidden="true"
          className="hidden sm:flex w-10 h-10 rounded-xl bg-surface items-center justify-center text-xl shadow-card-sm"
        >
          👥
        </span>
        <div className="flex-1 min-w-0">
          {status.kind === 'ask' && (
            <>
              <p className="text-[15px] font-semibold text-ink">¿Alguien te ayuda a digitar?</p>
              <p className="text-[13px] text-ink-2">
                Crea usuarios para que tu equipo digite contigo, cada uno desde su celular o computador. Todo entra a tu base, con el nombre
                de quien lo digitó.
              </p>
            </>
          )}
          {status.kind === 'pending' && (
            <>
              <p className="text-[15px] font-semibold text-ink">⏳ Solicitud enviada · {users(status.count)}</p>
              <p className="text-[13px] text-ink-2">Esperando respuesta del Super Admin.</p>
            </>
          )}
          {status.kind === 'rejected' && (
            <>
              <p className="text-[15px] font-semibold text-ink">No se aprobó por ahora</p>
              <p className="text-[13px] text-ink-2">
                {status.note ? `«${status.note}» — Super Admin` : 'Puedes volver a solicitarlos cuando quieras.'}
              </p>
            </>
          )}
          {status.kind === 'team' && (
            <>
              <p className="text-[15px] font-semibold text-ink">Tus usuarios de digitación</p>
              <p className="text-[13px] text-ink-2">
                {status.used} de {status.quota} creados
                {status.left > 0 ? ` · puedes crear ${status.left === 1 ? '1 más' : `${status.left} más`}` : ''}
              </p>
            </>
          )}
        </div>
        {(status.kind === 'ask' || status.kind === 'rejected') && (
          <button type="button" onClick={() => setAsking(true)} className={`${button} bg-accent text-white`}>
            {status.kind === 'ask' ? 'Solicitar usuarios' : 'Solicitar de nuevo'}
          </button>
        )}
        {status.kind === 'team' && (
          <button type="button" onClick={onOpenTeam} className={`${button} bg-surface text-accent border border-accent/30`}>
            Ver equipo
          </button>
        )}
      </div>
      {status.kind === 'ask' && (
        <p className="text-[12px] text-ink-2 mt-2 sm:pl-[52px]">El Super Admin aprueba cuántos usuarios puedes crear.</p>
      )}
      {asking && (
        <DigitizerRequestSheet
          hasTeam={(overview?.quota ?? 0) > 0}
          onClose={() => setAsking(false)}
          onSent={() => {
            setAsking(false)
            load()
          }}
        />
      )}
    </section>
  )
}

export default DigitizerTeamCard
