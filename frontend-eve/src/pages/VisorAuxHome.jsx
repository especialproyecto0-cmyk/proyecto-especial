import { lazy, Suspense, useMemo, useState } from 'react'
import AdminLayout from './AdminLayout.jsx'
import useHeartbeat from '../hooks/useHeartBeat.js'
import useHashRoute from '../hooks/useHashRoute.js'
import { PersonDetailContext } from '../hooks/personDetailContext.js'
import NotebookPersonSearch from './NotebookPersonSearch.jsx'
import AuxPersonCard from './AuxPersonCard.jsx'

const NotebookPanel = lazy(() => import('./NotebookPanel.jsx'))

function PanelFallback() {
  return (
    <div className="flex justify-center py-16">
      <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
    </div>
  )
}

// El Auxiliar del Visor (docs/contexto.md, punto 60; ADR 0014): solo la libreta de su Visor. Buscar a
// alguien de la campaña abre la ficha corta (AuxPersonCard), también al tocar un nombre en la libreta,
// en vez de la ficha completa que ve el Visor. Nada más de la campaña.
export default function VisorAuxHome({ user, onLogout }) {
  useHeartbeat()
  // Dentro de una reunión (pasar lista o nueva) el buscador de arriba sobra
  const inMeeting = !!useHashRoute().query.reunion
  const [card, setCard] = useState(null)
  const ficha = useMemo(() => ({ openPerson: (cedula) => setCard(cedula) }), [])

  return (
    <AdminLayout
      items={[{ id: 'notebook', label: 'Libreta' }]}
      activeItem="notebook"
      onSelectItem={() => {}}
      user={user}
      onLogout={onLogout}
      subtitle="Auxiliar del Visor"
    >
      <PersonDetailContext.Provider value={ficha}>
        <div className="space-y-5">
          {!inMeeting && (
            <section aria-label="Buscar a una persona de la campaña" className="bg-surface rounded-card shadow-card-sm p-4">
              <NotebookPersonSearch
                label="Buscar a una persona de la campaña"
                placeholder="Nombre o cédula"
                actionLabel="Ver"
                onPick={(p) => setCard(p.cedula)}
              />
            </section>
          )}
          <Suspense fallback={<PanelFallback />}>
            <NotebookPanel user={user} />
          </Suspense>
        </div>
        {card && <AuxPersonCard key={card} cedula={card} onClose={() => setCard(null)} />}
      </PersonDetailContext.Provider>
    </AdminLayout>
  )
}
