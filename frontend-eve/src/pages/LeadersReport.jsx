import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import Header from './Header.jsx'

function LeaderDashboard({ user, onLogout }) {
    const [affiliates, setAffiliates] = useState([])
    const [loading, setLoading] = useState(true)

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
        const formData = new FormData()
        formData.append('photo', file)

        try {
            await api.patch(`/affiliates/${cedula}/upload-photo`, formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            })
            loadAffiliates()
        } catch (err) {
            alert('Error al subir la foto')
        }
    }

    if (loading) {
        return <div className="p-8 text-center text-gray-500">Cargando afiliados...</div>
    }

    const uploadedCount = affiliates.filter((a) => a.photoStatus !== 'pending').length
    const total = affiliates.length
    const percentage = total > 0 ? Math.round((uploadedCount / total) * 100) : 0

    // Colores según qué tan avanzado va el progreso
    function progressColors(pct) {
        if (pct >= 100) return { bar: 'bg-green-500', text: 'text-green-600' }
        if (pct >= 50) return { bar: 'bg-yellow-500', text: 'text-yellow-600' }
        return { bar: 'bg-red-500', text: 'text-red-600' }
    }
    const colors = progressColors(percentage)

    return (
        <div className="min-h-screen bg-gray-50 p-6">
            <div className="max-w-2xl mx-auto">
                <Header title="Mis Afiliados" user={user} onLogout={onLogout} />

                {total > 0 && (
                    <div className="bg-white rounded-lg shadow p-4 mb-4">
                        <div className="flex justify-between items-baseline mb-2">
                            <span className="text-sm text-gray-600">Fotos subidas</span>
                            <span className={`text-2xl font-bold ${colors.text}`}>{percentage}%</span>
                        </div>
                        <div className="w-full bg-gray-200 rounded-full h-2.5">
                            <div
                                className={`h-2.5 rounded-full transition-all duration-500 ${colors.bar}`}
                                style={{ width: `${percentage}%` }}
                            ></div>
                        </div>
                        <p className="text-xs text-gray-500 mt-1">{uploadedCount} de {total} afiliados</p>
                    </div>
                )}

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

// Etiqueta visual según la fase del proceso de verificación
function PhotoStatusBadge({ status }) {
    const config = {
        pending: { label: 'Sin foto', style: 'bg-red-100 text-red-700' },
        uploaded: { label: 'Por validar', style: 'bg-yellow-100 text-yellow-700' },
        approved: { label: '✓ Validado', style: 'bg-green-100 text-green-700' },
        rejected: { label: '✗ Rechazado', style: 'bg-red-100 text-red-700' },
    }
    const { label, style } = config[status] || config.pending

    return <span className={`text-xs px-2 py-1 rounded font-medium ${style}`}>{label}</span>
}

// Color de fondo sutil de toda la tarjeta según el estado, para verlo de un vistazo
function cardBackground(status) {
    const backgrounds = {
        pending: 'bg-red-50/50 border-red-100',
        uploaded: 'bg-yellow-50/50 border-yellow-100',
        approved: 'bg-green-50/50 border-green-100',
        rejected: 'bg-red-50/50 border-red-100',
    }
    return backgrounds[status] || backgrounds.pending
}

function AffiliateCard({ affiliate, onPhotoUpload }) {
    const [showPreview, setShowPreview] = useState(false)

    function handleFileChange(e) {
        const file = e.target.files[0]
        if (file) {
            onPhotoUpload(affiliate.personCedula, file)
        }
        e.target.value = ''
    }

    const photoUrl = affiliate.photoPath ? `http://localhost:3000${affiliate.photoPath}` : null
    const buttonLabel = affiliate.photoStatus === 'pending' ? 'Subir foto' : 'Cambiar foto'
    // Una vez el Admin aprueba, el Líder ya no puede tocarla — evita perder una verificación válida sin que el Admin se entere
    const canChangePhoto = affiliate.photoStatus !== 'approved'

    return (
        <div className={`rounded-lg shadow p-4 flex justify-between items-center border ${cardBackground(affiliate.photoStatus)}`}>
            <div>
                <p className="font-medium text-gray-800">
                    {affiliate.person.firstName} {affiliate.person.lastName}
                </p>
                <p className="text-sm text-gray-500">CC {affiliate.personCedula}</p>
                {affiliate.person.phone && (
                    <p className="text-sm text-gray-500">Tel: {affiliate.person.phone}</p>
                )}
                {affiliate.person.address && (
                    <p className="text-sm text-gray-500">Dirección: {affiliate.person.address}</p>
                )}
                {affiliate.votingPlace ? (
                    <>
                        <p className="text-sm text-gray-500">Puesto: {affiliate.votingPlace}</p>
                        {affiliate.votingTable && <p className="text-sm text-gray-500">Mesa: {affiliate.votingTable}</p>}
                    </>
                ) : (
                    <p className="text-sm text-gray-400">Puesto de votación: pendiente de cruce</p>
                )}
            </div>

            <div className="flex items-center gap-3">
                {photoUrl && (
                    <img
                        src={photoUrl}
                        alt="Foto de verificación"
                        onClick={() => setShowPreview(true)}
                        className="w-12 h-12 rounded object-cover border border-gray-200 cursor-pointer hover:opacity-80"
                    />
                )}

                <PhotoStatusBadge status={affiliate.photoStatus} />

                {canChangePhoto && (
                    <label className="cursor-pointer bg-purple-600 text-white text-sm px-3 py-2 rounded hover:bg-purple-700">
                        {buttonLabel}
                        <input type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
                    </label>
                )}
            </div>

            {showPreview && photoUrl && (
                <div
                    className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4"
                    onClick={() => setShowPreview(false)}
                >
                    <img src={photoUrl} alt="Foto de verificación en grande" className="max-w-full max-h-full rounded-lg" />
                </div>
            )}
        </div>
    )
}

export default LeaderDashboard