import { useEffect } from 'react'
import useHashRoute, { navigate } from './useHashRoute.js'
import { screenFromPath, pathForScreen } from '../utils/hashRoute.js'
import { DEFAULT_ITEM } from '../utils/navigation.js'

// Navegación de Admin, Supervisor y Visor, leída de la URL (ver hashRoute.js).
// Antes cada dashboard repetía el mismo estado (pestaña, sub-pestaña de
// Organización, filtros del "ver líderes →") y nada de eso quedaba en la URL:
// "Atrás" sacaba de la app y recargar te devolvía a la primera pantalla.
//
// allowedIds: las opciones de menú de este rol — una URL a una pantalla que
// el rol no tiene (link compartido por un Admin, por ejemplo) cae en Inicio.
// Pasa null mientras todavía no se sabe (ej. Admin esperando clientMode).
export default function useDashboardNav(allowedIds) {
  const route = useHashRoute()
  const { item, sub } = screenFromPath(route.path)
  const ready = allowedIds !== null
  const isAllowed = ready && item !== null && allowedIds.includes(item)
  const activeItem = !ready ? null : isAllowed ? item : DEFAULT_ITEM

  // URL vacía, desconocida o de una pantalla que este rol no tiene: se corrige
  // sin agregar una entrada al historial (si no, "Atrás" volvería a la mala).
  useEffect(() => {
    if (ready && !isAllowed) navigate({ path: pathForScreen(DEFAULT_ITEM), query: route.query }, { replace: true })
  }, [ready, isAllowed, route.query])

  const go = (target, targetSub, query = {}) => navigate({ path: pathForScreen(target, targetSub), query })

  return {
    activeItem,
    query: route.query,
    selectItem: (id, targetSub = null, query = {}) => go(id, targetSub, query),
    orgSubTab: activeItem === 'organization' ? (sub ?? 'groups') : 'groups',
    // Cambiar de sub-pestaña a mano limpia el filtro heredado de un drill-down
    selectOrgSubTab: (subTab) => go('organization', subTab),
    leadersFilter: activeItem === 'organization' && sub === 'leaders' ? (route.query.coordinador ?? null) : null,
    affiliatesFilter: activeItem === 'organization' && sub === 'affiliates' ? (route.query.lider ?? null) : null,
    goToLeaders: (coordinatorCedula) => go('organization', 'leaders', { coordinador: coordinatorCedula }),
    goToAffiliates: (leaderCedula) => go('organization', 'affiliates', { lider: leaderCedula }),
    uploadsSubTab: activeItem === 'uploads' ? (sub ?? 'excel') : 'excel',
    selectUploadsSubTab: (subTab) => go('uploads', subTab),
    pedagogySubTab: activeItem === 'pedagogy' ? (sub ?? 'leaders') : 'leaders',
    selectPedagogySubTab: (subTab) => go('pedagogy', subTab),
    transportSubTab: activeItem === 'transport' ? (sub ?? 'points') : 'points',
    selectTransportSubTab: (subTab) => go('transport', subTab),
  }
}
