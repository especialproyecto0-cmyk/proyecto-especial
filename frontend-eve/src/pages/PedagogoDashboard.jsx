import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import AdminLayout from './AdminLayout.jsx'
import LocationGate from './LocationGate.jsx'
import { Segmented } from './assignmentsUi.jsx'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import { getKept } from '../utils/offlineData.js'
import { ownerOf } from '../utils/offlineQueue.js'
import { campaignHas } from '../utils/campaignFeatures.js'
import useHashRoute from '../hooks/useHashRoute.js'
import { pendingActivityOps } from '../utils/activityQueue.js'

const PedagogyFieldPanel = lazy(() => import('./PedagogyFieldPanel.jsx'))
const FieldActivities = lazy(() => import('./FieldActivities.jsx'))

function PanelFallback() {
  return (
    <div className="flex justify-center py-16">
      <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
    </div>
  )
}

// El rol Pedagogo: visitar líderes de campo y dejar la nota — sin ver censo,
// credenciales ni el resto de la organización, mismo patrón que
// ReviewerDashboard (dashboard chiquito). Con una actividad abierta para los
// pedagogos (punto 64), también «Actividades»: entregar a sus líderes con foto.
// El Admin decide por cada pedagogo qué ve (Pedagogía › Asignaciones): solo Visitas
// (como viene, punto 87), las dos o solo Actividades (alguien que solo registra).
// Si le reparten coordinadores en una actividad para coordinadores, «Actividades»
// le sale aunque tenga «Solo Visitas» (el servidor solo le manda esas).
// La ubicación (si hace falta pedirla) la maneja LocationGate.
function PedagogoDashboard({ user, onLogout }) {
  const hasActivities = campaignHas(user?.campaign?.type ?? 'concejal', 'activities')
  const [mine, setMine] = useState(null) // { view, activities }
  // Un link a #/actividades abre de una vez «Actividades» (si la tiene)
  const route = useHashRoute()
  const [active, setActive] = useState(() => (route.path[0] === 'actividades' ? 'activities' : null))

  const load = useCallback(() => {
    if (!hasActivities) return
    getKept(() => api.get('/activities/mine'), 'actividades', { owner: ownerOf(user) })
      .then((data) => setMine(data))
      .catch(() => setMine((m) => m ?? { view: 'visits', activities: [] }))
  }, [hasActivities, user])
  useEffect(() => {
    load()
  }, [load])
  useVisibleInterval(load, 60_000)

  // Entregas que quedaron en el celular (o no entraron): «Actividades» sigue saliendo para subirlas o avisar
  const [queued, setQueued] = useState(0)
  useEffect(() => {
    if (!hasActivities) return
    pendingActivityOps(ownerOf(user))
      .then((ops) => setQueued(ops.length))
      .catch(() => undefined)
  }, [hasActivities, user])

  const view = mine?.view ?? 'visits'
  const open = mine?.activities ?? []
  const items = [
    ...(view !== 'activities' ? [{ id: 'pedagogy', label: 'Pedagogía Líderes' }] : []),
    ...(view === 'activities' || open.length > 0 || queued > 0 ? [{ id: 'activities', label: 'Actividades' }] : []),
  ]
  const current = items.find((i) => i.id === active)?.id ?? items[0]?.id ?? 'pedagogy'

  return (
    <LocationGate onLogout={onLogout}>
      <AdminLayout items={items} activeItem={current} onSelectItem={setActive} user={user} onLogout={onLogout} subtitle="Panel de Pedagogo">
        {items.length > 1 && (
          <div className="mb-3">
            <Segmented
              label="Qué ver"
              value={current}
              options={[
                ['pedagogy', 'Visitas'],
                ['activities', 'Actividades'],
              ]}
              onChange={setActive}
            />
          </div>
        )}
        <Suspense fallback={<PanelFallback />}>
          {/* Hasta saber qué ve (un pedagogo de «Solo Actividades» no abre las visitas) */}
          {hasActivities && !mine && <PanelFallback />}
          {current === 'pedagogy' && (!hasActivities || mine) && <PedagogyFieldPanel />}
          {current === 'activities' &&
            (mine ? (
              <FieldActivities
                user={user}
                activities={open}
                grouped
                onCountsChanged={load}
                onQueueChanged={setQueued}
                emptyNote={view === 'activities' ? 'Tu cuenta es solo para actividades: no ves las visitas de Pedagogía.' : null}
              />
            ) : (
              <p className="text-[14px] text-ink-2">Cargando…</p>
            ))}
        </Suspense>
      </AdminLayout>
    </LocationGate>
  )
}

export default PedagogoDashboard
