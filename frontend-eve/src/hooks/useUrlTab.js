import useHashRoute, { navigate } from './useHashRoute.js'
import { parseHash, tabFromQuery } from '../utils/hashRoute.js'

// Pestaña interna de una pantalla guardada en la URL (?param=slug), para que
// Atrás, recargar y compartir el link la respeten. La de por defecto no se
// escribe (la URL queda limpia). Devuelve [pestañaActiva, elegirPestaña].
export default function useUrlTab(param, slugs, defaultId) {
  const route = useHashRoute()
  const active = tabFromQuery(route.query[param], slugs, defaultId)

  function select(id) {
    const current = parseHash(window.location.hash)
    navigate({ path: current.path, query: { ...current.query, [param]: id === defaultId ? null : slugs[id] } })
  }

  return [active, select]
}
