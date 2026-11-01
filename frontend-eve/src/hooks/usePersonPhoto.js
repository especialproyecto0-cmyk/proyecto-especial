import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import { useCampaignHas } from './campaignContext.js'

// La foto de la persona de una cédula, para la ficha (ver PersonPhotoHeader.jsx).
// Todas las campañas la tienen, también las Edil (lo que no tienen es la foto
// del volante, ver utils/campaignFeatures.js).
export default function usePersonPhoto(cedula) {
  const hasPhotos = useCampaignHas('personPhotos')
  const [loaded, setLoaded] = useState({ cedula: null, photo: null })
  const [version, setVersion] = useState(0)
  useEffect(() => {
    if (!hasPhotos || !cedula) return
    let cancelled = false
    api
      .get(`/person-photos/${encodeURIComponent(cedula)}`)
      .then((res) => !cancelled && setLoaded({ cedula, photo: res.data.photo }))
      .catch(() => !cancelled && setLoaded({ cedula, photo: null }))
    return () => {
      cancelled = true
    }
  }, [cedula, hasPhotos, version])
  const reload = useCallback(() => setVersion((v) => v + 1), [])
  return { enabled: hasPhotos, ready: loaded.cedula === cedula, photo: loaded.cedula === cedula ? loaded.photo : null, reload }
}
