import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import api from '../api/axios.js'
import { getReportAffiliates, getScopedAffiliates, scopedLoadError } from '../utils/reportData.js'

// Los afiliados de los coordinadores marcados (punto 68): los listados ya no bajan a toda la campaña. Trae solo
// los que faltan y los guarda por coordinador (desmarcar y volver a marcar no vuelve a pedir). Con toda la
// campaña marcada, pide los datos de siempre, que el servidor arma una vez para todos.
//
//   const scope = useCoordinatorAffiliates(coordinators, selected)   // selected: Set de cédulas; null = a pedido
//   scope.affiliates, scope.loading, scope.error, scope.retry()
//   const byCoordinator = await scope.load(cedulas)                 // a pedido (al bajar el Excel o el PDF)
//   scope.isLoaded(cedulas)

const WAIT_MS = 300 // marcar varios seguidos hace un solo pedido
const EMPTY = Object.freeze({ byCoordinator: new Map(), all: null })

export default function useCoordinatorAffiliates(coordinators, selected = null) {
  // Lo guardado (para los pedidos) y su foto para pintar (se cambia entera cada vez que llega algo)
  const store = useRef({ byCoordinator: new Map(), all: null, asking: new Map() })
  const [shown, setShown] = useState(EMPTY)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  // Al salir de la pantalla se cancela lo que iba en camino: lo guardado es de esta pantalla (hallazgo n.º 65)
  const leaving = useRef(null)
  useEffect(() => {
    const controller = new AbortController()
    leaving.current = controller
    return () => controller.abort()
  }, [])

  const isLoaded = useCallback((cedulas) => [...cedulas].every((c) => store.current.byCoordinator.has(c)), [])

  // Trae lo que falta de esos coordinadores y devuelve coordinador → sus afiliados
  const load = useCallback(
    async (cedulas) => {
      const s = store.current
      const list = [...new Set(cedulas)]
      const asked = new Set(list)
      const whole = coordinators.length > 0 && coordinators.every((c) => asked.has(c.personCedula))
      const missing = list.filter((c) => !s.byCoordinator.has(c) && !s.asking.has(c))
      if (missing.length > 0) {
        const request = (async () => {
          const got = whole
            ? (await getReportAffiliates(api)).data
            : await getScopedAffiliates(api, { coordinators: missing, signal: leaving.current?.signal })
          const groups = new Map((whole ? coordinators.map((c) => c.personCedula) : missing).map((c) => [c, []]))
          for (const a of got) groups.get(a.leader?.coordinatorCedula)?.push(a)
          for (const [c, mine] of groups) s.byCoordinator.set(c, mine)
          if (whole) s.all = got
        })()
        missing.forEach((c) => s.asking.set(c, request))
        try {
          await request
        } finally {
          missing.forEach((c) => s.asking.delete(c))
          setShown({ byCoordinator: new Map(s.byCoordinator), all: s.all })
        }
      }
      // Los que pidió otro pedido que sigue en camino
      await Promise.all([...new Set(list.map((c) => s.asking.get(c)).filter(Boolean))])
      return new Map(list.map((c) => [c, s.byCoordinator.get(c) ?? []]))
    },
    [coordinators],
  )

  // Lo marcado, en el orden de la lista de coordinadores
  const wanted = useMemo(
    () => (selected ? coordinators.map((c) => c.personCedula).filter((c) => selected.has(c)) : []),
    [coordinators, selected],
  )

  useEffect(() => {
    if (!selected || wanted.length === 0 || isLoaded(wanted)) return
    const timer = setTimeout(() => {
      load(new Set(wanted))
        .then(() => setError(''))
        .catch((err) => setError(scopedLoadError(err, 'No se pudieron traer los afiliados. Revisa tu conexión e inténtalo de nuevo.')))
    }, WAIT_MS)
    return () => clearTimeout(timer)
  }, [selected, wanted, isLoaded, load, attempt])

  const loading = wanted.some((c) => !shown.byCoordinator.has(c))
  const affiliates = useMemo(() => {
    // Toda la campaña: tal cual llegó (con los afiliados de un líder sin coordinador, si los hay)
    if (shown.all && wanted.length > 0 && wanted.length === coordinators.length) return shown.all
    return wanted.flatMap((c) => shown.byCoordinator.get(c) ?? [])
  }, [wanted, coordinators, shown])

  const retry = useCallback(() => {
    setError('')
    setAttempt((n) => n + 1)
  }, [])

  return { affiliates, loading, error, retry, load, isLoaded }
}
