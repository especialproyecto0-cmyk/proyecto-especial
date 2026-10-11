import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import PhotoThumb from './PhotoThumb.jsx'

// Las fotos no son públicas (están privadas en Amazon) — para mostrar cualquier foto de
// afiliado hay que pedirle a nuestro backend una URL firmada (válida solo con
// sesión iniciada y el rol correcto), en vez de usar directo lo guardado en la base.
// version: cuándo se subió — si cambia (foto reemplazada), se vuelve a pedir.
function AuthenticatedPhoto({ cedula, version, alt, className, onClick }) {
    const [photo, setPhoto] = useState(null) // { url, thumbUrl }

    useEffect(() => {
        let cancelled = false
        api
            .get(`/affiliates/${cedula}/photo-url`)
            .then((res) => {
                if (!cancelled) setPhoto(res.data)
            })
            .catch(() => {
                // si falla (ej. la foto ya no existe), simplemente no mostramos nada
            })
        return () => {
            cancelled = true
        }
    }, [cedula, version])

    if (!photo?.url) return null

    // Se ve la miniatura; onClick recibe la URL de la grande ya firmada (para
    // abrirla en el visor sin pedirla otra vez)
    return (
        <PhotoThumb
            thumbUrl={photo.thumbUrl}
            url={photo.url}
            alt={alt}
            className={className}
            onClick={onClick ? () => onClick(photo.url) : undefined}
        />
    )
}

export default AuthenticatedPhoto