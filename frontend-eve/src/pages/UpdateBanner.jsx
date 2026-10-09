import { useEffect, useState } from 'react'
import { onNewVersion } from '../utils/appUpdate.js'

// Aviso de que hay una versión nueva de EVE publicada (ver utils/appUpdate.js):
// no recarga de golpe, por si había algo a medio llenar — la persona toca
// "Actualizar" cuando quiera.
function UpdateBanner() {
  const [visible, setVisible] = useState(false)

  useEffect(() => onNewVersion(() => setVisible(true)), [])

  if (!visible) return null
  return (
    <div
      role="status"
      className="fixed left-1/2 -translate-x-1/2 bottom-4 z-[2900] w-[calc(100%-2rem)] max-w-md bg-purple-700 text-white rounded-xl shadow-lg px-4 py-3 flex items-center gap-3"
    >
      <p className="text-sm flex-1">Hay una versión nueva de EVE.</p>
      <button
        onClick={() => window.location.reload()}
        className="bg-white text-purple-700 text-sm font-medium px-3 py-1.5 rounded-lg shrink-0"
      >
        Actualizar
      </button>
      <button onClick={() => setVisible(false)} className="text-purple-200 text-sm px-1 shrink-0" aria-label="Después">
        Después
      </button>
    </div>
  )
}

export default UpdateBanner
