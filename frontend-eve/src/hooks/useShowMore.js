import { useState } from 'react'
import { SHOW_MORE_STEP, sliceForShowMore } from '../utils/showMore.js'

// Lista de a pocos con "Ver más" (ver utils/showMore.js). resetKey: cuando
// cambia (otra búsqueda u otro filtro) se vuelve a empezar desde arriba.
export default function useShowMore(items, resetKey = '', step = SHOW_MORE_STEP) {
  const [state, setState] = useState({ key: resetKey, limit: step })
  const limit = state.key === resetKey ? state.limit : step
  const { visible, remaining } = sliceForShowMore(items, limit)
  const showMore = () => setState({ key: resetKey, limit: limit + step * 2 })
  return { visible, remaining, showMore }
}
