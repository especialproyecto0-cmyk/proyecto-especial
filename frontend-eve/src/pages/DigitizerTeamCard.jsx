import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import { teamStatus } from '../utils/digitizers.js'
import DigitizerRequestSheet from './DigitizerRequestSheet.jsx'

// Arriba de Cargas › Manual: si hay mucha gente por digitar, pedir digitadores
// (o ver cómo va la solicitud, o ir al equipo). onOpenTeam lleva a la
// pestaña Digitadores.
function DigitizerTeamCard({ onOpenTeam }) {
  const [overview, setOverview] = useState(null)
  const [asking, setAsking] = useState(false)

  const load = useCallback(() => {
    api
      .get('/digitizers')
      .then((res) => setOverview(res.data))
      .catch(() => setOverview(null))
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const status = teamStatus(overview)
  if (!status) return null

  const button = 'h-10 px-4 rounded-card-sm text-[14px] font-semibold shrink-0'
  return (
    <section aria-label="Digitadores" className="mb-4 rounded-card border border-accent/20 bg-gradient-to-br from-accent/5 to-purple-50 p-4">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <span aria-hidden="true" className="hidden sm:flex w-10 h-10 rounded-xl bg-surface items-center justify-center text-xl shadow-card-sm">
          👥
        </span>
        <div className="flex-1 min-w-0">
          {status.kind === 'ask' && (
            <>
              <p className="text-[15px] font-semibold text-ink">¿Mucha gente por digitar?</p>
              <p className="text-[13px] text-ink-2">Pide digitadores que te ayuden. Lo que digiten entra a tu campaña, con su nombre.</p>
            </>
          )}
          {status.kind === 'pending' && (
            <>
              <p className="text-[15px] font-semibold text-ink">⏳ Solicitud enviada · {status.count === 1 ? '1 digitador' : `${status.count} digitadores`}</p>
              <p className="text-[13px] text-ink-2">Esperando respuesta del Super Admin.</p>
            </>
          )}
          {status.kind === 'rejected' && (
            <>
              <p className="text-[15px] font-semibold text-ink">No aprobado por ahora</p>
              <p className="text-[13px] text-ink-2">{status.note ? `«${status.note}» — Super Admin` : 'Puedes volver a pedirlos cuando quieras.'}</p>
            </>
          )}
          {status.kind === 'team' && (
            <>
              <p className="text-[15px] font-semibold text-ink">Tu equipo de digitación</p>
              <p className="text-[13px] text-ink-2">
                {status.used} de {status.quota} digitadores creados
                {status.left > 0 ? ` · puedes crear ${status.left === 1 ? '1 más' : `${status.left} más`}` : ''}
              </p>
            </>
          )}
        </div>
        {(status.kind === 'ask' || status.kind === 'rejected') && (
          <button type="button" onClick={() => setAsking(true)} className={`${button} bg-accent text-white`}>
            {status.kind === 'ask' ? 'Pedir digitadores' : 'Pedir de nuevo'}
          </button>
        )}
        {status.kind === 'team' && (
          <button type="button" onClick={onOpenTeam} className={`${button} bg-surface text-accent border border-accent/30`}>
            Ver equipo
          </button>
        )}
      </div>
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
