import { useState, useEffect } from 'react'
import api from '../api/axios.js'

function LeaderDashboard({ user, onLogout }) {
  const [affiliates, setAffiliates] = useState([])
  const [loading, setLoading] = useState(true)

  // useEffect con [] vacío al final = "corre esto UNA VEZ, apenas el componente aparece en pantalla"
  useEffect(() => {
    loadAffiliates()
  }, [])

  async function loadAffiliates() {
    setLoading(true)
    try {
      const response = await api.get(`/affiliates/by-leader/${user.personCedula}`)
      setAffiliates(response.data)
    } catch (err) {
      console.error('Error cargando afiliados', err)
    } finally {
      setLoading(false)
    }
  }

  async function handlePhotoUpload(cedula, file) {
    const formData = new FormData() // así se construye un envío de archivo (multipart)
    formData.append('photo', file)

    try {
      await api.patch(`/affiliates/${cedula}/verify`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      // Después de subir la foto, recargamos la lista para ver el estado actualizado
      loadAffiliates()
    } catch (err) {
      alert('Error al subir la foto')
    }
  }

  if (loading) {
    return <div className="p-8 text-center text-gray-500">Cargando afiliados...</div>
  }

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="max-w-2xl mx-auto">
        <div className="flex justify-between items-center mb-6">
          <h1 className="text-xl font-bold text-gray-800">Mis Afiliados</h1>
          <button
            onClick={onLogout}
            className="text-sm text-gray-500 hover:text-gray-700"
          >
            Cerrar sesión
          </button>
        </div>

        <div className="space-y-3">
          {affiliates.map((affiliate) => (
            <AffiliateCard
              key={affiliate.personCedula}
              affiliate={affiliate}
              onPhotoUpload={handlePhotoUpload}
            />
          ))}
        </div>

        {affiliates.length === 0 && (
          <p className="text-center text-gray-500 mt-8">No tienes afiliados asignados todavía</p>
        )}
      </div>
    </div>
  )
}

// Componente separado para cada tarjeta de afiliado, así el código queda más ordenado
function AffiliateCard({ affiliate, onPhotoUpload }) {
  const [showPreview, setShowPreview] = useState(false)

  function handleFileChange(e) {
    const file = e.target.files[0]
    if (file) {
      onPhotoUpload(affiliate.personCedula, file)
    }
    e.target.value = '' // permite subir el mismo archivo dos veces seguidas si hace falta
  }

  const photoUrl = affiliate.photoPath ? `http://localhost:3000${affiliate.photoPath}` : null

  return (
    <div className="bg-white rounded-lg shadow p-4 flex justify-between items-center">
      <div>
        <p className="font-medium text-gray-800">
          {affiliate.person.firstName} {affiliate.person.lastName}
        </p>
        <p className="text-sm text-gray-500">CC {affiliate.personCedula}</p>
        <p className="text-sm text-gray-500">
          {affiliate.votingPlace || 'Puesto de votación: pendiente'}
        </p>
      </div>

      <div className="flex items-center gap-3">
        {affiliate.verified ? (
          <>
            {photoUrl && (
              <img
                src={photoUrl}
                alt="Foto de verificación"
                onClick={() => setShowPreview(true)}
                className="w-12 h-12 rounded object-cover border border-gray-200 cursor-pointer hover:opacity-80"
              />
            )}
            <span className="text-green-600 text-sm font-medium">✓ Verificado</span>

            <label className="cursor-pointer text-purple-600 text-xs underline hover:text-purple-800">
              Cambiar foto
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleFileChange}
              />
            </label>
          </>
        ) : (
          <label className="cursor-pointer bg-purple-600 text-white text-sm px-3 py-2 rounded hover:bg-purple-700">
            Subir foto
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileChange}
            />
          </label>
        )}
      </div>

      {/* Modal de vista previa: solo se muestra cuando showPreview es true */}
      {showPreview && photoUrl && (
        <div
          className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4"
          onClick={() => setShowPreview(false)} // clic fuera de la imagen cierra el modal
        >
          <img
            src={photoUrl}
            alt="Foto de verificación en grande"
            className="max-w-full max-h-full rounded-lg"
          />
        </div>
      )}
    </div>
  )
}

export default LeaderDashboard