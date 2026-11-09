import { useCallback, useMemo } from 'react'
import useHashRoute, { navigate } from './useHashRoute.js'

// Filtros que viven en la dirección de la página (?estado=pending&sobre=leader…):
// «Atrás» y recargar no los pierden. keys: los nombres en la URL. set(patch):
// cambia los que vengan (vacío o null los quita), sin agregar al historial.
export default function useQueryFilters(keys) {
  const route = useHashRoute()
  const names = keys.join(',')
  const signature = JSON.stringify(keys.map((k) => route.query[k] ?? ''))
  const values = useMemo(() => {
    const vals = JSON.parse(signature)
    return Object.fromEntries(names.split(',').map((k, i) => [k, vals[i]]))
  }, [signature, names])
  const set = useCallback(
    (patch) => {
      const query = { ...route.query }
      for (const [k, v] of Object.entries(patch)) query[k] = v || null
      navigate({ path: route.path, query }, { replace: true })
    },
    [route],
  )
  return [values, set]
}
