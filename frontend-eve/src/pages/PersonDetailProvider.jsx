import { useCallback, useMemo, lazy, Suspense } from 'react'
import { PersonDetailContext } from '../hooks/personDetailContext.js'
import useHashRoute, { navigate } from '../hooks/useHashRoute.js'
import { parseHash, parseFichaStack } from '../utils/hashRoute.js'

const PersonDetailPanel = lazy(() => import('./PersonDetailPanel.jsx'))

// Cuántas fichas seguidas se abrieron con un push al historial desde que se
// salió de una pantalla sin ficha — para que "Atrás"/cerrar usen el historial
// del navegador cuando se puede (y el botón Atrás del celular haga lo mismo),
// y reemplacen la URL cuando la ficha llegó por un link compartido.
const pushedDepth = () => window.history.state?.fichaDepth ?? 0

function currentRoute() {
  return parseHash(window.location.hash)
}

function withStack(route, stack) {
  return { path: route.path, query: { ...route.query, ficha: stack.join(',') } }
}

// Pila de fichas abiertas: tocar un líder dentro de la ficha de su
// coordinador agrega una ficha encima (y "Atrás" vuelve a la anterior), así
// se baja en cascada Coordinador → Líder → Afiliado sin perder el camino.
// La pila vive en la URL (?ficha=c1,l1,a1): se puede recargar o mandar el link.
//
// canEdit: Admin y Supervisor ven "Editar" dentro de la ficha.
// notebook: el Visor ve en la ficha su libreta (notas y reuniones de esa persona).
// visorNotebook: el Admin ve las reuniones del Visor con esa persona y cuántas notas tiene.
function PersonDetailProvider({ children, canEdit = false, notebook = false, visorNotebook = false }) {
  const route = useHashRoute()
  const stack = useMemo(() => parseFichaStack(route.query.ficha), [route.query.ficha])

  const openPerson = useCallback((cedula) => {
    const r = currentRoute()
    const current = parseFichaStack(r.query.ficha)
    if (current[current.length - 1] === cedula) return
    navigate(withStack(r, [...current, cedula]), { state: { fichaDepth: pushedDepth() + 1 } })
  }, [])

  // Vuelve `steps` fichas atrás: con el historial si esas fichas se abrieron
  // aquí mismo, o reemplazando la URL si llegaron por un link.
  const popFichas = useCallback((steps) => {
    if (steps <= 0) return
    const r = currentRoute()
    const current = parseFichaStack(r.query.ficha)
    if (pushedDepth() >= steps) window.history.go(-steps)
    else navigate(withStack(r, current.slice(0, Math.max(current.length - steps, 0))), { replace: true })
  }, [])

  const value = useMemo(() => ({ openPerson }), [openPerson])

  return (
    <PersonDetailContext.Provider value={value}>
      {children}
      {stack.length > 0 && (
        <Suspense fallback={null}>
          <PersonDetailPanel
            stack={stack}
            canEdit={canEdit}
            notebook={notebook}
            visorNotebook={visorNotebook}
            onBack={() => popFichas(1)}
            onJump={(index) => popFichas(stack.length - 1 - index)}
            onClose={() => popFichas(stack.length)}
          />
        </Suspense>
      )}
    </PersonDetailContext.Provider>
  )
}

export default PersonDetailProvider
