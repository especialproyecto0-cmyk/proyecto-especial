import { useState, useEffect } from 'react'
import api from '../api/axios.js'

// Las fotos ya no son públicas en Cloudinary — para mostrar cualquier foto de
// afiliado hay que pedirle a nuestro backend una URL firmada (válida solo con
// sesión iniciada y el rol correcto), en vez de usar directo lo guardado en la base.
function AuthenticatedPhoto({ cedula, alt, className, onClick }) {
    const [url, setUrl] = useState(null)

    useEffect(() => {
        let cancelled = false
        api
            .get(`/affiliates/${cedula}/photo-url`)
            .then((res) => {
                if (!cancelled) setUrl(res.data.url)
            })
            .catch(() => {
                // si falla (ej. la foto ya no existe), simplemente no mostramos nada
            })
        return () => {
            cancelled = true
        }
    }, [cedula])

    if (!url) return null

    // onClick recibe la URL ya firmada (para abrirla en el visor sin pedirla otra vez)
    return <img src={url} alt={alt} className={className} onClick={onClick ? () => onClick(url) : undefined} />
}

export default AuthenticatedPhoto