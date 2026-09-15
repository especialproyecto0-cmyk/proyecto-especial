import { useState } from 'react'
import api from '../api/axios.js'
import AdminLayout from './AdminLayout.jsx'
import PhotoReviewPanel from './PhotoReviewPanel.jsx'
import CoordinatorsPanel from './CoordinatorsPanel.jsx'
import LeadersPanel from './LeadersPanel.jsx'
import AffiliatesPanel from './AffiliatesPanel.jsx'

function AdminDashboard({ user, onLogout }) {
  const [activeItem, setActiveItem] = useState('review')
  const [pendingCount, setPendingCount] = useState(0)

  // Filtros que "viajan" entre paneles cuando navegas desde un drill-down
  // (ej. clic en "ver líderes" de un coordinador puntual)
  const [leadersFilter, setLeadersFilter] = useState(null)
  const [affiliatesFilter, setAffiliatesFilter] = useState(null)

  const menuItems = [
    { id: 'review', label: 'Revisar fotos', badge: pendingCount },
    { id: 'coordinators', label: 'Coordinadores' },
    { id: 'leaders', label: 'Líderes' },
    { id: 'affiliates', label: 'Afiliados' },
    { id: 'uploads', label: 'Cargas masivas' },
  ]

  function goToLeaders(coordinatorCedula) {
    setLeadersFilter(coordinatorCedula)
    setActiveItem('leaders')
  }

  function goToAffiliates(leaderCedula) {
    setAffiliatesFilter(leaderCedula)
    setActiveItem('affiliates')
  }

  // Al entrar manualmente por el menú (no por drill-down), limpiamos el filtro heredado
  function handleSelectItem(id) {
    if (id === 'leaders') setLeadersFilter(null)
    if (id === 'affiliates') setAffiliatesFilter(null)
    setActiveItem(id)
  }

  return (
    <AdminLayout
      items={menuItems}
      activeItem={activeItem}
      onSelectItem={handleSelectItem}
      user={user}
      onLogout={onLogout}
    >
      {activeItem === 'review' && <PhotoReviewPanel onCountChange={setPendingCount} />}

      {activeItem === 'coordinators' && <CoordinatorsPanel onViewLeaders={goToLeaders} />}

      {activeItem === 'leaders' && (
        <LeadersPanel initialCoordinatorFilter={leadersFilter} onViewAffiliates={goToAffiliates} />
      )}

      {activeItem === 'affiliates' && <AffiliatesPanel initialLeaderFilter={affiliatesFilter} />}

      {activeItem === 'uploads' && (
        <div>
          <h2 className="text-lg font-bold text-gray-800 mb-4">Cargas masivas</h2>
          <div className="space-y-4">
            <UploadCard title="Cargar Coordinadores" endpoint="/coordinators/bulk-upload" />
            <UploadCard title="Cargar Líderes" endpoint="/leaders/bulk-upload" />
            <UploadCard title="Cargar Afiliados" endpoint="/affiliates/bulk-upload" />
          </div>
        </div>
      )}
    </AdminLayout>
  )
}

function UploadCard({ title, endpoint }) {
  const [file, setFile] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [results, setResults] = useState(null)

  async function handleUpload() {
    if (!file) return

    setUploading(true)
    setResults(null)

    const formData = new FormData()
    formData.append('file', file)

    try {
      const response = await api.post(endpoint, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      setResults(response.data)
    } catch (err) {
      setResults([{ success: false, message: 'Error al subir el archivo' }])
    } finally {
      setUploading(false)
    }
  }

  const successCount = results ? results.filter((r) => r.success).length : 0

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

      {results && (
        <div className="mt-3">
          <p className="text-sm text-gray-600 mb-2">
            {successCount} de {results.length} registros cargados correctamente
          </p>

          <div className="max-h-48 overflow-y-auto border border-gray-200 rounded">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 sticky top-0">
                <tr>
                  <th className="text-left px-3 py-2 font-medium text-gray-600">Cédula</th>
                  <th className="text-left px-3 py-2 font-medium text-gray-600">Nombre</th>
                  <th className="text-left px-3 py-2 font-medium text-gray-600">Estado</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r, i) => (
                  <tr key={i} className="border-t border-gray-100">
                    <td className="px-3 py-2 text-gray-700">{r.cedula}</td>
                    <td className="px-3 py-2 text-gray-700">
                      {r.firstName} {r.lastName}
                    </td>
                    <td className="px-3 py-2">
                      {r.success ? (
                        <span className="text-green-600">✓ Cargado</span>
                      ) : (
                        <span className="text-red-500" title={r.message}>
                          ✗ Error
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

export default AdminDashboard