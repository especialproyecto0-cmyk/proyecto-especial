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
// El Admin decide por cada pedagogo qué ve (Pedagogía › Asignaciones): las dos
// (como viene), solo Visitas o solo Actividades (alguien que solo reparte).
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
      .catch(() => setMine((m) => m ?? { view: 'both', activities: [] }))
  }, [hasActivities, user])
  useEffect(() => {
    load()
  }, [load])
  useVisibleInterval(load, 60_000)

  const view = mine?.view ?? 'both'
  const open = mine?.activities ?? []
  const items = [
    ...(view !== 'activities' ? [{ id: 'pedagogy', label: 'Pedagogía Líderes' }] : []),
    ...(view === 'activities' || (view !== 'visits' && open.length > 0) ? [{ id: 'activities', label: 'Actividades' }] : []),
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
            (open.length > 0 ? (
              <FieldActivities user={user} activities={open} grouped onCountsChanged={load} />
            ) : (
              <NoActivityOpen soloActivities={view === 'activities'} loading={!mine} />
            ))}
        </Suspense>
      </AdminLayout>
    </LocationGate>
  )
}

function NoActivityOpen({ soloActivities, loading }) {
  if (loading) return <p className="text-[14px] text-ink-2">Cargando…</p>
  return (
    <div className="space-y-3">
      <section className="rounded-card bg-surface shadow-card-sm px-5 py-7 flex flex-col items-center text-center gap-2">
        <p className="text-[17px] font-semibold text-ink">No hay ninguna actividad abierta</p>
        <p className="text-[14px] text-ink-2">
          Cuando el admin abra una, te sale aquí con los líderes que tienes asignados. Puedes cerrar la app y volver más tarde.
        </p>
      </section>
      {soloActivities && <p className="text-[12px] text-center text-ink-2">Tu cuenta es solo para entregas: no ves las visitas de Pedagogía.</p>}
    </div>
  )
}

export default PedagogoDashboard
