import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import { getKept, kept, keptOwner } from '../utils/offlineData.js'
import { ownerOf, readQueue } from '../utils/offlineQueue.js'
import { campaignHas } from '../utils/campaignFeatures.js'
import { leaderUsesDigit } from '../utils/leaderDigit.js'
import LeaderDashboard from './LeaderDashboard.jsx'
import CoordinatorHome from './CoordinatorHome.jsx'

// El líder entra a su panel de siempre («Mis afiliados»). Si el Admin le prendió digitar su propia
// gente (punto 91), entra a la pantalla con pestañas del coordinador (Mis afiliados · Digitar · Lo
// que no entró), que digita solo para él. Se revisa al entrar y cada 5 minutos.
const KEPT = 'coordinador'
const KIND = 'coordinator-affiliate'

export default function LeaderHome({ user, onLogout, onSwitchRole }) {
  const canDigit = campaignHas(user?.campaign?.type ?? 'concejal', 'leaderDigit')
  // undefined: todavía no se sabe; null: no digita. Lo último que se vio, para no esperar al servidor.
  const [me, setMe] = useState(() => (canDigit ? (kept(keptOwner(), KEPT)?.data ?? undefined) : null))
  const load = useCallback(() => {
    if (!canDigit) return
    getKept(() => api.get('/coordinator-digit/me'), KEPT)
      .then(setMe)
      .catch(() => setMe((prev) => prev ?? null))
  }, [canDigit])
  useEffect(() => {
    load()
  }, [load])
  useVisibleInterval(load, 5 * 60_000)

  // Lo que dejó guardado sin señal: aunque le apaguen el permiso, ve qué pasó con eso
  const queued = readQueue(ownerOf(user)).pending.filter((p) => p.kind === KIND).length

  if (me === undefined) {
    return (
      <p role="status" className="p-8 text-center text-[14px] text-ink-2">
        Cargando…
      </p>
    )
  }
  if (leaderUsesDigit(me, { queued })) return <CoordinatorHome user={user} onLogout={onLogout} onSwitchRole={onSwitchRole} />
  return <LeaderDashboard user={user} onLogout={onLogout} onSwitchRole={onSwitchRole} />
}
