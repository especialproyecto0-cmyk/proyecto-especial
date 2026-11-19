import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../api/axios.js'

// Páginas de una lista del servidor (notas o reuniones de la libreta), con buscador y filtros.
// data: lo demás que manda el servidor (los números de cada botón, el resumen…).
// errorStatus: el código del error (ej. 403 cuando al Admin se le cerraron las notas del Visor).
// Al cambiar de ruta (Notas «Lista» ↔ «Por persona») las filas son de otra forma:
// mientras llegan las nuevas no se muestran las viejas (rompían la pantalla).
const EMPTY_PAGE = { rows: [], total: 0, loading: true, error: '', errorStatus: null, data: null }

export default function usePagedList(path, params, version, { pageSize = 30 } = {}) {
  const key = JSON.stringify(params)
  const [state, setState] = useState({ ...EMPTY_PAGE, path })
  const latest = useRef(0)
  const load = useCallback(
    (offset) => {
      const ask = ++latest.current
      setState((s) => ({ ...s, loading: true }))
      api
        .get(path, { params: { ...JSON.parse(key), limit: pageSize, offset } })
        .then((res) => {
          if (ask !== latest.current) return
          setState((s) => ({
            rows: offset === 0 || s.path !== path ? res.data.rows : [...s.rows, ...res.data.rows],
            total: res.data.total,
            loading: false,
            error: '',
            errorStatus: null,
            data: res.data,
            path,
          }))
        })
        .catch((err) => {
          if (ask !== latest.current) return
          setState((s) => ({
            ...(s.path === path ? s : EMPTY_PAGE),
            path,
            loading: false,
            error: 'No se pudo cargar. Intenta de nuevo.',
            errorStatus: err?.response?.status ?? null,
          }))
        })
    },
    [path, key, pageSize],
  )
  useEffect(() => {
    const timer = setTimeout(() => load(0), JSON.parse(key).search ? 300 : 0)
    return () => clearTimeout(timer)
  }, [load, key, version])
  // Quitar de la lista lo que se acaba de borrar, sin volver a pedirla (y la cuenta baja igual).
  // La página siguiente se pide desde las que quedan, que es donde sigue en el servidor.
  const drop = useCallback(
    (gone) =>
      setState((s) => {
        const rows = s.rows.filter((row) => !gone(row))
        return { ...s, rows, total: Math.max(0, s.total - (s.rows.length - rows.length)) }
      }),
    [],
  )
  const shown = state.path === path ? state : { ...EMPTY_PAGE, path }
  return [shown, () => load(shown.rows.length), drop]
}
