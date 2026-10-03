import { useState, useCallback, useMemo, lazy, Suspense } from 'react'
import { PersonDetailContext } from '../hooks/personDetailContext.js'

const PersonDetailPanel = lazy(() => import('./PersonDetailPanel.jsx'))

// Pila de fichas abiertas: tocar un líder dentro de la ficha de su
// coordinador agrega una ficha encima (y "Atrás" vuelve a la anterior), así
// se baja en cascada Coordinador → Líder → Afiliado sin perder el camino.
function PersonDetailProvider({ children }) {
  const [stack, setStack] = useState([])

  const openPerson = useCallback((cedula) => {
    setStack((prev) => (prev[prev.length - 1] === cedula ? prev : [...prev, cedula]))
  }, [])

  const value = useMemo(() => ({ openPerson }), [openPerson])

  return (
    <PersonDetailContext.Provider value={value}>
      {children}
      {stack.length > 0 && (
        <Suspense fallback={null}>
          <PersonDetailPanel
            stack={stack}
            onBack={() => setStack((prev) => prev.slice(0, -1))}
            onJump={(index) => setStack((prev) => prev.slice(0, index + 1))}
            onClose={() => setStack([])}
          />
        </Suspense>
      )}
    </PersonDetailContext.Provider>
  )
}

export default PersonDetailProvider
