import { useState } from 'react'
import api from '../api/axios.js'

function AdminDashboard({ user, onLogout }) {
  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="max-w-2xl mx-auto">
        <div className="flex justify-between items-center mb-6">
          <h1 className="text-xl font-bold text-gray-800">Panel de Admin</h1>
          <button
            onClick={onLogout}
            className="text-sm text-gray-500 hover:text-gray-700"
          >
            Cerrar sesión
          </button>
        </div>

        <div className="space-y-4">
          <UploadCard
            title="Cargar Coordinadores"
            endpoint="/coordinators/bulk-upload"
          />
          <UploadCard
            title="Cargar Líderes"
            endpoint="/leaders/bulk-upload"
          />
          <UploadCard
            title="Cargar Afiliados"
            endpoint="/affiliates/bulk-upload"
          />
        </div>
      </div>
    </div>
  )
}

// Una tarjeta reutilizable de "subir Excel" — recibe a qué endpoint mandar el archivo
function UploadCard({ title, endpoint }) {
  const [file, setFile] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [result, setResult] = useState(null)

  async function handleUpload() {
    if (!file) return

    setUploading(true)
    setResult(null)

    const formData = new FormData()
    formData.append('file', file)

    try {
      const response = await api.post(endpoint, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      setResult({ success: true, ...response.data })
    } catch (err) {
      setResult({ success: false, message: 'Error al subir el archivo' })
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-3">{title}</p>

      <div className="flex gap-2">
        <input
          type="file"
          accept=".xlsx,.xls"
          onChange={(e) => setFile(e.target.files[0])}
          className="flex-1 text-sm text-gray-600"
        />
        <button
          onClick={handleUpload}
          disabled={!file || uploading}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          {uploading ? 'Subiendo...' : 'Subir'}
        </button>
      </div>

      {result && result.success && (
        <p className="text-sm text-green-600 mt-2">
          ✓ {result.total} registros cargados
          {result.errors.length > 0 && ` (${result.errors.length} con errores)`}
        </p>
      )}
      {result && !result.success && (
        <p className="text-sm text-red-500 mt-2">{result.message}</p>
      )}
    </div>
  )
}

export default AdminDashboard