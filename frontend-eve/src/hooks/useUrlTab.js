import useHashRoute, { navigate } from './useHashRoute.js'
import { parseHash, tabFromQuery } from '../utils/hashRoute.js'

// Pestaña interna de una pantalla guardada en la URL (?param=slug), para que
// Atrás, recargar y compartir el link la respeten. La de por defecto no se
// escribe (la URL queda limpia). Devuelve [pestañaActiva, elegirPestaña].
// clearOnChange: parámetros que son de la pestaña anterior y se borran al
// cambiar (ej. el orden de un informe no aplica al siguiente).
export default function useUrlTab(param, slugs, defaultId, clearOnChange = []) {
  const route = useHashRoute()
  const active = tabFromQuery(route.query[param], slugs, defaultId)

  function select(id) {
    const current = parseHash(window.location.hash)
    const cleared = id === active ? {} : Object.fromEntries(clearOnChange.map((p) => [p, null]))
    navigate({ path: current.path, query: { ...current.query, ...cleared, [param]: id === defaultId ? null : slugs[id] } })
  }

  return [active, select]
}
