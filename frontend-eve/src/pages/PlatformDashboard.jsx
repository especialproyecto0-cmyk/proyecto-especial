import { useState, useEffect, useCallback } from 'react'
import api from '../api/axios.js'
import { enterCampaignSession, reloadAtHome } from '../utils/platformSession.js'

const TYPE_LABEL = { concejal: 'Concejal', edil: 'Edil' }
const TYPE_HELP = {
  concejal: 'Todos los módulos, como EVE de siempre.',
  edil: 'Solo cargar su información y ver lo relacionado con el censo.',
}
const count = (n, one, many) => `${n.toLocaleString('es-CO')} ${n === 1 ? one : many}`
const EMPTY_FORM = { name: '', type: 'edil', adminFirstName: '', adminLastName: '' }

// Panel del Super Admin: todas las campañas (cada una es un universo aparte),
// crear una nueva con su primer usuario, y entrar a cualquiera como soporte.
function PlatformDashboard({ user, onLogout }) {
  const [campaigns, setCampaigns] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState(EMPTY_FORM)
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState(null)
  const [entering, setEntering] = useState(null)

  const load = useCallback(async () => {
    try {
      const res = await api.get('/platform/campaigns')
      setCampaigns(res.data)
      setError('')
    } catch {
      setError('No se pudieron cargar las campañas')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await)
    load()
  }, [load])

  async function handleCreate(e) {
    e.preventDefault()
    setCreating(true)
    setError('')
    try {
      const res = await api.post('/platform/campaigns', form)
      setCreated(res.data)
      setForm(EMPTY_FORM)
      load()
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo crear la campaña')
    } finally {
      setCreating(false)
    }
  }

  async function handleEnter(campaign) {
    setEntering(campaign.id)
    try {
      const res = await api.post(`/platform/campaigns/${campaign.id}/enter`)
      enterCampaignSession(res.data)
      reloadAtHome()
    } catch (err) {
      alert(err.response?.data?.message ?? 'No se pudo entrar a la campaña')
      setEntering(null)
    }
  }

  const field = (key) => ({ value: form[key], onChange: (e) => setForm((f) => ({ ...f, [key]: e.target.value })) })
  const inputClass = 'w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400'

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-6">
      <div className="max-w-4xl mx-auto">
        <div className="flex justify-between items-start gap-3 mb-6">
          <div>
            <h1 className="text-xl font-bold text-gray-800">Campañas</h1>
            <p className="text-sm text-gray-500">Super Admin — cada campaña es un universo aparte: nadie ve los datos de otra.</p>
          </div>
          <div className="text-right shrink-0">
            <p className="text-sm font-medium text-gray-700">{user.firstName || user.username}</p>
            <button onClick={onLogout} className="text-xs text-gray-500 hover:text-gray-700">
              Cerrar sesión
            </button>
          </div>
        </div>

        {error && <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2 mb-4">{error}</p>}

        <div className="space-y-3 mb-8">
          {loading && <p className="text-sm text-gray-500">Cargando campañas...</p>}
          {campaigns.map((c) => (
            <div key={c.id} className="bg-white rounded-lg shadow p-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-medium text-gray-800">{c.name}</p>
                  <span
                    className={`text-xs px-2 py-0.5 rounded-full ${c.type === 'edil' ? 'bg-blue-100 text-blue-700' : 'bg-purple-100 text-purple-700'}`}
                  >
                    {TYPE_LABEL[c.type] ?? c.type}
                  </span>
                  {!c.active && <span className="text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-700">Suspendida</span>}
                </div>
                <p className="text-sm text-gray-500 mt-1">
                  {count(c.coordinators, 'coordinador', 'coordinadores')} · {count(c.leaders, 'líder', 'líderes')} ·{' '}
                  {count(c.affiliates, 'afiliado', 'afiliados')} · {count(c.users, 'usuario', 'usuarios')}
                </p>
              </div>
              <button
                onClick={() => handleEnter(c)}
                disabled={entering !== null}
                className="shrink-0 text-sm bg-purple-600 text-white px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
              >
                {entering === c.id ? 'Entrando...' : 'Entrar como soporte'}
              </button>
            </div>
          ))}
        </div>

        <div className="bg-white rounded-lg shadow p-4">
          <h2 className="font-medium text-gray-800 mb-1">Nueva campaña</h2>
          <p className="text-xs text-gray-500 mb-4">
            Se crea vacía, con su propio responsable (un Admin de esa campaña). La contraseña se muestra una sola vez.
          </p>

          <form onSubmit={handleCreate} className="space-y-3">
            <div>
              <label className="text-xs text-gray-600 block mb-1">Nombre de la campaña</label>
              <input type="text" placeholder="Ej. Edil Carlos Ruiz" className={inputClass} {...field('name')} />
            </div>
            <div>
              <label className="text-xs text-gray-600 block mb-1">Tipo</label>
              <select className={inputClass} {...field('type')}>
                <option value="edil">Edil</option>
                <option value="concejal">Concejal</option>
              </select>
              <p className="text-xs text-gray-400 mt-1">{TYPE_HELP[form.type]}</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-gray-600 block mb-1">Nombres del responsable</label>
                <input type="text" className={inputClass} {...field('adminFirstName')} />
              </div>
              <div>
                <label className="text-xs text-gray-600 block mb-1">Apellidos del responsable</label>
                <input type="text" className={inputClass} {...field('adminLastName')} />
              </div>
            </div>
            <button
              type="submit"
              disabled={creating || !form.name.trim() || !form.adminFirstName.trim() || !form.adminLastName.trim()}
              className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
            >
              {creating ? 'Creando...' : 'Crear campaña'}
            </button>
          </form>

          {created && (
            <div className="mt-4 bg-green-50 border border-green-200 rounded p-3 text-sm">
              <p className="font-medium text-green-800 mb-1">
                Campaña «{created.campaign.name}» creada. Credenciales del responsable:
              </p>
              <p>
                Usuario: <span className="font-mono font-medium">{created.credentials.username}</span>
              </p>
              <p>
                Contraseña: <span className="font-mono font-medium">{created.credentials.password}</span>
              </p>
              <p className="text-xs text-green-700 mt-1">Cópialas ahora: la contraseña no se vuelve a mostrar.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default PlatformDashboard
