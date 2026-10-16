import { useEffect, useState } from 'react'
import { onNewVersion, updateNow } from '../utils/appUpdate.js'

// Aviso de que hay una versión nueva de EVE publicada (ver utils/appUpdate.js):
// no recarga de golpe — se actualiza sola en un momento tranquilo (sin nada a
// medias), o cuando la persona toque "Actualizar ahora". La × solo cierra el aviso.
function UpdateBanner() {
  const [visible, setVisible] = useState(false)

  useEffect(() => onNewVersion(() => setVisible(true)), [])

  if (!visible) return null
  return (
    <div
      role="status"
      className="fixed left-1/2 -translate-x-1/2 bottom-4 z-[2900] w-[calc(100%-2rem)] max-w-md bg-purple-700 text-white rounded-xl shadow-lg pl-4 pr-2 py-3 flex items-center gap-2"
    >
      <p className="text-sm flex-1 leading-snug">
        Hay una versión nueva de EVE.
        <span className="block text-[13px] text-purple-100 mt-0.5">Se actualiza sola cuando no tengas nada a medias.</span>
      </p>
      <button onClick={updateNow} className="bg-white text-purple-700 text-sm font-semibold px-3 py-2 rounded-lg shrink-0">
        Actualizar ahora
      </button>
      <button
        onClick={() => setVisible(false)}
        className="w-9 h-9 shrink-0 inline-flex items-center justify-center rounded-lg text-purple-100 text-xl leading-none hover:bg-white/10"
        aria-label="Cerrar aviso"
      >
        ×
      </button>
    </div>
  )
}

export default UpdateBanner
