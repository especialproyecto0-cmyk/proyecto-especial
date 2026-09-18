import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import { setUploadBlocker } from '../utils/uploadBlockerStore.js'
import UploadBlockingOverlay from './UploadBlockingOverlay.jsx'

function CensusPanel() {
    const [status, setStatus] = useState(null)
    const [censoFile, setCensoFile] = useState(null)
    const [divipolFile, setDivipolFile] = useState(null)
    const [uploading, setUploading] = useState(false)
    const [crossing, setCrossing] = useState(false)
    const [crossResult, setCrossResult] = useState(null)

    useEffect(() => {
        loadStatus()
    }, [])

    async function loadStatus() {
        const response = await api.get('/census/status')
        setStatus(response.data)
    }

    async function handleUpload() {
        if (!censoFile && !divipolFile) return

        setUploading(true)
        setUploadBlocker(true, 'Subiendo archivo(s) del censo... son archivos grandes, puede tardar un poco.')

        const formData = new FormData()
        if (censoFile) formData.append('censoFile', censoFile)
        if (divipolFile) formData.append('divipolFile', divipolFile)

        try {
            await api.post('/census/upload', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            })
            setCensoFile(null)
            setDivipolFile(null)
            loadStatus()
        } catch (err) {
            alert('Error al subir los archivos')
        } finally {
            setUploading(false)
            setUploadBlocker(false)
        }
    }

    async function handleCross() {
        setCrossing(true)
        setCrossResult(null)
        setUploadBlocker(true, 'Cruzando el censo contra tus afiliados... no cierres esta pantalla hasta que termine.')

        try {
            const response = await api.post('/census/cross')
            setCrossResult(response.data)
        } catch (err) {
            alert(err.response?.data?.message || 'Error al cruzar el censo')
        } finally {
            setCrossing(false)
            setUploadBlocker(false)
        }
    }

    function formatFileInfo(info) {
        if (!info || !info.exists) return 'No cargado'
        const sizeMb = (info.size / 1024 / 1024).toFixed(1)
        return `${sizeMb} MB — actualizado ${new Date(info.updatedAt).toLocaleString('es-CO')}`
    }

    const canCross = status?.censo?.exists && status?.divipol?.exists

    return (
        <div>
            <UploadBlockingOverlay />

            <h2 className="text-lg font-bold text-gray-800 mb-1">Censo Electoral</h2>
            <p className="text-sm text-gray-600 mb-4">
                Sube tu censo (.DBF) y el directorio de puestos (.DBF), y cruza a todos los afiliados con un botón.
            </p>

            <div className="bg-white rounded-lg shadow p-4 mb-4">
                <p className="font-medium text-gray-800 mb-3">Archivos actuales</p>

                <div className="space-y-2 mb-4">
                    <div className="flex justify-between text-sm">
                        <span className="text-gray-600">Censo.DBF</span>
                        <span className={status?.censo?.exists ? 'text-green-600' : 'text-gray-400'}>
                            {formatFileInfo(status?.censo)}
                        </span>
                    </div>
                    <div className="flex justify-between text-sm">
                        <span className="text-gray-600">divipol.DBF</span>
                        <span className={status?.divipol?.exists ? 'text-green-600' : 'text-gray-400'}>
                            {formatFileInfo(status?.divipol)}
                        </span>
                    </div>
                </div>

                <div className="space-y-2 mb-3">
                    <div>
                        <label className="text-xs text-gray-500 block mb-1">Censo.DBF (cédulas + puesto/mesa)</label>
                        <input type="file" accept=".dbf" onChange={(e) => setCensoFile(e.target.files[0])} disabled={uploading} className="text-sm text-gray-600" />
                    </div>
                    <div>
                        <label className="text-xs text-gray-500 block mb-1">divipol.DBF (directorio de puestos)</label>
                        <input type="file" accept=".dbf" onChange={(e) => setDivipolFile(e.target.files[0])} disabled={uploading} className="text-sm text-gray-600" />
                    </div>
                </div>

                <button
                    onClick={handleUpload}
                    disabled={(!censoFile && !divipolFile) || uploading}
                    className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
                >
                    {uploading ? 'Subiendo...' : 'Subir archivo(s)'}
                </button>
            </div>

            <div className="bg-white rounded-lg shadow p-4">
                <p className="font-medium text-gray-800 mb-1">Cruzar Censo</p>
                <p className="text-xs text-gray-500 mb-3">
                    Busca a cada Afiliado en el censo y llena su puesto de votación, dirección y mesa. Puedes repetirlo cada vez
                    que actualices los archivos.
                </p>

                <button
                    onClick={handleCross}
                    disabled={!canCross || crossing}
                    className="bg-green-600 text-white text-sm px-4 py-2 rounded hover:bg-green-700 disabled:opacity-50"
                >
                    {crossing ? 'Cruzando...' : 'Cruzar Censo'}
                </button>

                {!canCross && (
                    <p className="text-xs text-red-500 mt-2">Sube ambos archivos antes de cruzar.</p>
                )}

                {crossResult && (
                    <div className="mt-3 bg-gray-50 rounded p-3 text-sm">
                        <p className="text-gray-700">Total procesados: <strong>{crossResult.total}</strong></p>
                        <p className="text-green-600">Encontrados en el censo: <strong>{crossResult.found}</strong></p>
                        <p className="text-red-500">No encontrados: <strong>{crossResult.notFound}</strong></p>
                    </div>
                )}
            </div>
        </div>
    )
}

export default CensusPanel