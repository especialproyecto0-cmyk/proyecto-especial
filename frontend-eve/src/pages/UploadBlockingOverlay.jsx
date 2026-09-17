import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { getUploadBlockerState, subscribeUploadBlocker } from './uploadBlockerStore.js'

// Se "monta" sobre TODA la página (usando un portal a document.body), tapando
// incluso el sidebar, para que no se pueda navegar a otra pestaña mientras
// hay una carga masiva corriendo. Reacciona al store — no necesita props.
function UploadBlockingOverlay() {
    const [state, setState] = useState(getUploadBlockerState())

    useEffect(() => {
        return subscribeUploadBlocker(setState)
    }, [])

    if (!state.active) return null

    return createPortal(
        <div className="fixed inset-0 bg-black/60 z-[9999] flex items-center justify-center">
            <div className="bg-white rounded-lg shadow-xl p-6 max-w-sm w-full mx-4 text-center">
                <div className="animate-spin h-10 w-10 border-4 border-purple-600 border-t-transparent rounded-full mx-auto mb-4"></div>
                <p className="font-medium text-gray-800 mb-1">Cargando información...</p>
                <p className="text-sm text-gray-500">
                    {state.message || 'No cierres esta ventana ni cambies de pantalla mientras esto termina.'}
                </p>
            </div>
        </div>,
        document.body,
    )
}

export default UploadBlockingOverlay