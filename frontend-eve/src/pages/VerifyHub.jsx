import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import CoordinatorVerify from './CoordinatorVerify.jsx'
import CampaignVerify from './CampaignVerify.jsx'

// «Verificar» del digitador: lo de sus coordinadores (CoordinatorVerify) y,
// si está en el equipo que verifica otra campaña antes de integrarla (o le
// dieron coordinadores fijos de ella), esa campaña (CampaignVerify), con su
// paquete. Arriba se escoge cuál; sin otras campañas, se ve como siempre.

const PICK_KEY = 'eve:verificar:que'
const n = (value) => (value ?? 0).toLocaleString('es-CO')

function readPick() {
  try {
    return sessionStorage.getItem(PICK_KEY) ?? 'mine'
  } catch {
    return 'mine'
  }
}

export default function VerifyHub() {
  const [sources, setSources] = useState([])
  const [pick, setPick] = useState(readPick)

  const loadSources = useCallback(() => {
    api
      .get('/campaign-verify/sources')
      .then((res) => setSources(res.data.sources ?? []))
      .catch(() => setSources([]))
  }, [])

  useEffect(() => {
    loadSources()
  }, [loadSources])

  function choose(next) {
    setPick(next)
    try {
      sessionStorage.setItem(PICK_KEY, next)
    } catch {
      // sin almacenamiento: vuelve a «Mis coordinadores» al recargar
    }
  }

  const source = sources.find((s) => String(s.sourceId) === pick)
  if (sources.length === 0) return <CoordinatorVerify />
  return (
    <div className="space-y-3">
      <div role="group" aria-label="Qué verificas" className="flex gap-2 overflow-x-auto -mx-4 px-4 pb-1 sm:mx-0 sm:px-0 sm:flex-wrap">
        <button
          type="button"
          aria-pressed={!source}
          onClick={() => choose('mine')}
          className={`shrink-0 min-h-11 px-4 rounded-full text-[14px] border ${
            !source ? 'bg-accent text-white border-accent font-semibold' : 'bg-surface text-ink border-hairline hover:bg-field'
          }`}
        >
          Mis coordinadores
        </button>
        {sources.map((s) => (
          <button
            key={s.sourceId}
            type="button"
            aria-pressed={source?.sourceId === s.sourceId}
            onClick={() => choose(String(s.sourceId))}
            className={`shrink-0 min-h-11 px-4 rounded-full text-[14px] border ${
              source?.sourceId === s.sourceId
                ? 'bg-accent text-white border-accent font-semibold'
                : 'bg-surface text-ink border-hairline hover:bg-field'
            }`}
          >
            Campaña {s.name}
            {s.packet?.pending > 0 ? ` · tu paquete: ${n(s.packet.pending)} por verificar` : ''}
          </button>
        ))}
      </div>
      {source ? <CampaignVerify key={source.sourceId} source={source} onChanged={loadSources} /> : <CoordinatorVerify />}
    </div>
  )
}
