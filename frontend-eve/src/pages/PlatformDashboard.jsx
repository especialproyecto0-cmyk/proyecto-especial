import { useState, useEffect, useCallback } from 'react'
import api from '../api/axios.js'
import { enterCampaignSession, reloadAtHome } from '../utils/platformSession.js'
import SubTabs from './SubTabs.jsx'
import { LogoutButton } from './AccountControls.jsx'
import CensusPanel from './CensusPanel.jsx'
import PlatformCompare from './PlatformCompare.jsx'
import PlatformIntegrate from './PlatformIntegrate.jsx'
import PlatformVerifications from './PlatformVerifications.jsx'
import PlatformBackups from './PlatformBackups.jsx'
import PlatformDigitizerRequests from './PlatformDigitizerRequests.jsx'
import PlatformPlaces from './PlatformPlaces.jsx'
import PlatformTransportPoints from './PlatformTransportPoints.jsx'
import PlatformGoogleMaps from './PlatformGoogleMaps.jsx'
import PlatformSecurity from './PlatformSecurity.jsx'
import PlatformMovements from './PlatformMovements.jsx'
import HistoryView from './HistoryView.jsx'
import { CampaignDiscreet, DiscreetBadge, DiscreetCreateFields, NeutralAddressCard } from './PlatformDiscreet.jsx'
import { AdminTwoFactorCreateField, AdminTwoFactorHint, CampaignAdminTwoFactor } from './PlatformAdminTwoFactor.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import { showError } from '../utils/notice.js'
import { recoveryLeftText, recoveryLow } from '../utils/twoFactor.js'

const TYPE_LABEL = { concejal: 'Concejal', edil: 'Edil' }
const TYPE_HELP = {
  concejal: 'Todos los módulos, como EVE de siempre.',
  edil: 'Solo cargar su información y ver lo relacionado con el censo.',
}
const count = (n, one, many) => `${n.toLocaleString('es-CO')} ${n === 1 ? one : many}`
// adminTwoFactor: la verificación en dos pasos del Admin sale prendida en las campañas nuevas (punto 48)
const EMPTY_FORM = { name: '', type: 'edil', adminFirstName: '', adminLastName: '', discreet: false, discreetName: '', adminTwoFactor: true }

const TABS = [
  { id: 'campaigns', label: 'Campañas' },
  { id: 'movements', label: 'Movimientos' },
  { id: 'requests', label: 'Digitación' },
  { id: 'neighborhoods', label: 'Barrios y ciudades' },
  { id: 'transportPoints', label: 'Puntos de transporte' },
  { id: 'google', label: 'Google Maps' },
  { id: 'compare', label: 'Cruzar' },
  { id: 'verify', label: 'Verificación' },
  { id: 'integrate', label: 'Integrar' },
  { id: 'census', label: 'Censo nacional' },
  { id: 'backups', label: 'Respaldos' },
  { id: 'security', label: 'Seguridad' },
]

// Panel del Super Admin: todas las campañas (cada una es un universo aparte),
// crear una nueva con su primer usuario, editarlas o suspenderlas, entrar a
// cualquiera como soporte; y el censo, que es uno solo para todas.
function PlatformDashboard({ user, onLogout }) {
  const [tab, setTab] = useState('campaigns')
  // Seguridad: «Tu cuenta» (dos pasos y sesiones) o «Historial de las campañas» (punto 11)
  const [securityTab, setSecurityTab] = useState('account')
  const [campaigns, setCampaigns] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState(EMPTY_FORM)
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState(null)
  const [entering, setEntering] = useState(null)
  // Solicitudes de digitadores: el contador de la pestaña se ve al entrar
  const [requests, setRequests] = useState(null)
  // Barrios y ciudades por revisar: el contador de la pestaña
  const [places, setPlaces] = useState({ neighborhoods: 0, cities: 0 })
  // «Gestionar ›» en una campaña: abre Digitación con esa campaña a la vista
  const [focusCampaign, setFocusCampaign] = useState(null)
  // «Movimientos ›» en una campaña: abre Movimientos con esa campaña
  const [movementsCampaign, setMovementsCampaign] = useState(null)
  // «Integrar lo verificado» desde Verificación: abre Integrar con las dos campañas ya escogidas
  const [integratePreset, setIntegratePreset] = useState(null)
  // Su verificación en dos pasos: con pocos códigos de respaldo, se avisa arriba
  const [security, setSecurity] = useState(null)

  const loadSecurity = useCallback(async () => {
    try {
      setSecurity((await api.get('/platform/security')).data)
    } catch {
      // Sin el dato, el panel abre igual
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await)
    loadSecurity()
  }, [loadSecurity])

  const loadRequests = useCallback(async () => {
    try {
      const res = await api.get('/platform/digitizer-requests')
      setRequests(res.data)
    } catch {
      setRequests((prev) => prev ?? { pendingCount: 0, pending: [], decided: [] })
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await)
    loadRequests()
  }, [loadRequests])

  const loadNeighborhoods = useCallback(async () => {
    // Las ciudades cuentan en todas las campañas: el servidor guarda el número unos minutos
    const [neighborhoods, cities] = await Promise.allSettled([api.get('/platform/neighborhoods/summary'), api.get('/platform/cities/summary')])
    // Sin alguno de los dos números, la pestaña igual abre
    setPlaces((prev) => ({
      neighborhoods: neighborhoods.status === 'fulfilled' ? neighborhoods.value.data.pending : prev.neighborhoods,
      cities: cities.status === 'fulfilled' ? cities.value.data.pending : prev.cities,
    }))
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await)
    loadNeighborhoods()
  }, [loadNeighborhoods])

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
      showError('No se pudo entrar a la campaña', err)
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
          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <p className="text-sm font-medium text-gray-700">{user.firstName || user.username}</p>
            <LogoutButton onLogout={onLogout} />
          </div>
        </div>

        <SubTabs
          tabs={TABS.map((t) => {
            const badge =
              t.id === 'requests'
                ? requests?.pendingCount
                : t.id === 'neighborhoods'
                  ? places.neighborhoods + places.cities
                  : t.id === 'security' && recoveryLow(security?.recoveryLeft)
                    ? '!'
                    : 0
            return badge
              ? {
                  ...t,
                  label: (
                    <>
                      {t.label}{' '}
                      <span className="ml-1 inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white">
                        {badge}
                      </span>
                    </>
                  ),
                }
              : t
          })}
          active={tab}
          onSelect={(id) => {
            setTab(id)
            setFocusCampaign(null)
            setIntegratePreset(null)
            setMovementsCampaign(null)
            if (id === 'requests') loadRequests()
            if (id === 'neighborhoods') loadNeighborhoods()
            if (id === 'security') loadSecurity()
          }}
        />

        {tab !== 'security' && recoveryLow(security?.recoveryLeft) && (
          <div role="status" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-card-sm border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-[14px] text-amber-900">
            <span className="flex-1 min-w-0">{recoveryLeftText(security.recoveryLeft)}. Genera códigos nuevos para no quedarte por fuera si pierdes el celular.</span>
            <button type="button" onClick={() => setTab('security')} className="min-h-9 font-medium underline">
              Ir a Seguridad
            </button>
          </div>
        )}

        {tab === 'security' && (
          <>
            <SubTabs
              tabs={[
                { id: 'account', label: 'Tu cuenta' },
                { id: 'history', label: 'Historial de las campañas' },
              ]}
              active={securityTab}
              onSelect={setSecurityTab}
            />
            {securityTab === 'account' ? <PlatformSecurity user={user} status={security} onChanged={loadSecurity} /> : <HistoryView scope="platform" />}
          </>
        )}

        {tab === 'neighborhoods' && <PlatformPlaces pending={places} onChanged={loadNeighborhoods} />}

        {tab === 'requests' && (
          <PlatformDigitizerRequests
            data={requests}
            focusCampaignId={focusCampaign}
            onChanged={() => {
              loadRequests()
              load()
            }}
          />
        )}

        {tab === 'census' && <CensusPanel platform />}
        {tab === 'transportPoints' && <PlatformTransportPoints />}
        {tab === 'google' && <PlatformGoogleMaps />}
        {tab === 'compare' && <PlatformCompare />}
        {tab === 'verify' && (
          <PlatformVerifications
            onIntegrate={(sourceId, destinationId) => {
              setIntegratePreset({ sourceId, destinationId })
              setTab('integrate')
            }}
          />
        )}
        {tab === 'integrate' && (
          <PlatformIntegrate
            key={integratePreset ? `${integratePreset.sourceId}-${integratePreset.destinationId}` : 'nuevo'}
            preset={integratePreset}
            onOpenVerify={() => setTab('verify')}
            onIntegrated={load}
          />
        )}
        {tab === 'backups' && <PlatformBackups />}
        {tab === 'movements' && (
          <PlatformMovements
            key={`${movementsCampaign ?? 'primera'}-${campaigns.length > 0}`}
            campaigns={campaigns}
            focusCampaignId={movementsCampaign}
            loading={loading}
          />
        )}

        {tab === 'campaigns' && (
          <>
            {error && <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2 mb-4">{error}</p>}

            <AdminTwoFactorHint campaigns={campaigns} />
            <div className="space-y-3 mb-8">
              {loading && <p className="text-sm text-gray-500">Cargando campañas...</p>}
              {campaigns.map((c) => (
                <CampaignCard
                  key={c.id}
                  campaign={c}
                  entering={entering}
                  onEnter={handleEnter}
                  onChanged={load}
                  onManageDigitization={() => {
                    setFocusCampaign(c.id)
                    setTab('requests')
                    loadRequests()
                    window.scrollTo({ top: 0 })
                  }}
                  onMovements={() => {
                    setMovementsCampaign(c.id)
                    setTab('movements')
                    window.scrollTo({ top: 0 })
                  }}
                />
              ))}
            </div>

            <NeutralAddressCard />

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
                {/* Modo discreto (ver PlatformDiscreet.jsx): mejor desde que se crea */}
                <DiscreetCreateFields value={form} onChange={(patch) => setForm((f) => ({ ...f, ...patch }))} />
                {/* Verificación en dos pasos del Admin (ver PlatformAdminTwoFactor.jsx) */}
                <AdminTwoFactorCreateField value={form.adminTwoFactor} onChange={(adminTwoFactor) => setForm((f) => ({ ...f, adminTwoFactor }))} />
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
                  <p className="font-medium text-green-800 mb-1">Campaña «{created.campaign.name}» creada. Credenciales del responsable:</p>
                  <p>
                    Usuario: <span className="font-mono font-medium">{created.credentials.username}</span>
                  </p>
                  <p>
                    Contraseña: <span className="font-mono font-medium">{created.credentials.password}</span>
                  </p>
                  {created.securityCode && (
                    <p>
                      Código de seguridad (para los borrados): <span className="font-mono font-medium">{created.securityCode}</span>
                    </p>
                  )}
                  <p className="text-xs text-green-700 mt-1">
                    Cópialas ahora: la contraseña no se vuelve a mostrar. El código lo ves siempre en la tarjeta de la campaña.
                  </p>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function CampaignCard({ campaign: c, entering, onEnter, onChanged, onManageDigitization, onMovements }) {
  // Preguntas en una ventana de la app, no la del navegador
  const [confirm, confirmDialog] = useConfirm()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(c.name)
  const [type, setType] = useState(c.type)
  const [busy, setBusy] = useState(false)
  const [credentials, setCredentials] = useState(null)
  const [editingCode, setEditingCode] = useState(false)
  const [code, setCode] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [confirmName, setConfirmName] = useState('')

  async function patch(body) {
    setBusy(true)
    try {
      await api.patch(`/platform/campaigns/${c.id}`, body)
      onChanged()
      return true
    } catch (err) {
      showError('No se pudo guardar el cambio', err)
      return false
    } finally {
      setBusy(false)
    }
  }

  async function handleSave() {
    if (type !== c.type) {
      const ok = await confirm({
        title: `¿Pasar «${c.name}» a ${type === 'edil' ? 'Edil' : 'Concejal'}?`,
        message:
          type === 'edil'
            ? 'Dejará de ver fotos, credenciales, pedagogía, llamadas, transporte y censo. Sus datos no se borran.'
            : 'Tendrá todos los módulos.',
        confirmLabel: 'Cambiar',
      })
      if (!ok) return
    }
    if (await patch({ name, type })) setEditing(false)
  }

  async function handleToggleActive() {
    const ok = await confirm(
      c.active
        ? {
            title: `¿Suspender «${c.name}»?`,
            message: 'Nadie de esa campaña podrá entrar (ni los que ya están adentro, desde su próxima acción). Sus datos no se tocan.',
            confirmLabel: 'Suspender',
            danger: true,
          }
        : { title: `¿Reactivar «${c.name}»?`, message: 'Todos sus usuarios vuelven a poder entrar.', confirmLabel: 'Reactivar' },
    )
    if (ok) await patch({ active: !c.active })
  }

  async function handleSaveCode() {
    if (await patch({ securityCode: code })) setEditingCode(false)
  }

  async function handleDelete() {
    setBusy(true)
    try {
      await api.delete(`/platform/campaigns/${c.id}`, { data: { confirmName } })
      onChanged()
    } catch (err) {
      showError('No se pudo eliminar la campaña', err)
      setBusy(false)
    }
  }

  async function handleResetPassword() {
    const ok = await confirm({
      title: `¿Contraseña nueva para el responsable de «${c.name}»?`,
      message: 'La anterior deja de servir.',
      confirmLabel: 'Generar',
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await api.post(`/platform/campaigns/${c.id}/reset-admin-password`)
      setCredentials(res.data)
    } catch (err) {
      showError('No se pudo cambiar la contraseña', err)
    } finally {
      setBusy(false)
    }
  }

  const inputClass = 'border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400'
  const secondary = 'text-sm border border-gray-300 text-gray-700 px-3 py-2 rounded hover:bg-gray-50 disabled:opacity-50'

  return (
    <div className={`bg-white rounded-lg shadow p-4 ${c.active ? '' : 'opacity-80'}`}>
      {confirmDialog}
      {editing ? (
        <div className="flex flex-col sm:flex-row gap-2 mb-3">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={`${inputClass} sm:flex-1`}
            aria-label="Nombre de la campaña"
          />
          <select value={type} onChange={(e) => setType(e.target.value)} className={inputClass} aria-label="Tipo">
            <option value="edil">Edil</option>
            <option value="concejal">Concejal</option>
          </select>
        </div>
      ) : (
        <div className="min-w-0 mb-3">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-medium text-gray-800">{c.name}</p>
            <span
              className={`text-xs px-2 py-0.5 rounded-full ${c.type === 'edil' ? 'bg-blue-100 text-blue-700' : 'bg-purple-100 text-purple-700'}`}
            >
              {TYPE_LABEL[c.type] ?? c.type}
            </span>
            {!c.active && <span className="text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-700">Suspendida</span>}
            <DiscreetBadge campaign={c} />
          </div>
          {c.discreet && <p className="text-xs text-gray-500 mt-0.5">La gente de fuera ve «{c.discreetName}». El Admin sí ve EVE.</p>}
          {c.responsible && (
            <p className="text-xs text-gray-400 mt-0.5">
              Responsable: {c.responsible.name ?? '—'} · usuario <span className="font-mono text-gray-600">{c.responsible.username}</span>
            </p>
          )}
          {editingCode ? (
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.trim())}
                maxLength={12}
                className={`${inputClass} font-mono w-36`}
                aria-label="Código de seguridad nuevo"
              />
              <button
                onClick={handleSaveCode}
                disabled={busy || !/^[A-Za-z0-9]{4,12}$/.test(code)}
                className="text-xs bg-purple-600 text-white px-3 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
              >
                Guardar
              </button>
              <button onClick={() => setEditingCode(false)} className="text-xs text-gray-500 hover:text-gray-700 px-1">
                Cancelar
              </button>
              <p className="w-full text-xs text-gray-400">De 4 a 12 letras o números. Se lo pide a esta campaña para borrar datos.</p>
            </div>
          ) : (
            <p className="text-xs text-gray-400 mt-0.5">
              Código de seguridad: <span className="font-mono text-gray-600">{c.securityCode}</span> ·{' '}
              <button
                onClick={() => {
                  setCode(c.securityCode ?? '')
                  setEditingCode(true)
                }}
                className="text-purple-600 hover:underline"
              >
                Cambiar
              </button>
            </p>
          )}
          <p className="text-sm text-gray-500 mt-1">
            {count(c.coordinators, 'coordinador', 'coordinadores')} · {count(c.leaders, 'líder', 'líderes')} ·{' '}
            {count(c.affiliates, 'afiliado', 'afiliados')} · {count(c.users, 'usuario', 'usuarios')}
          </p>
          {(c.digitizers ?? 0) > 0 && (
            <button
              type="button"
              onClick={onManageDigitization}
              className="mt-2 w-full flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-100"
            >
              <span aria-hidden="true">👥</span>
              <span className="flex-1 min-w-0">
                Digitación:{' '}
                <b>
                  {c.digitizers} de {c.digitizerQuota}
                </b>{' '}
                {c.digitizerQuota === 1 ? 'usuario' : 'usuarios'}
              </span>
              <span className="text-purple-600 font-medium whitespace-nowrap">Gestionar ›</span>
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {editing ? (
          <>
            <button
              onClick={handleSave}
              disabled={busy || !name.trim()}
              className="text-sm bg-purple-600 text-white px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
            >
              {busy ? 'Guardando...' : 'Guardar'}
            </button>
            <button
              onClick={() => {
                setEditing(false)
                setName(c.name)
                setType(c.type)
              }}
              className={secondary}
            >
              Cancelar
            </button>
          </>
        ) : (
          <>
            <button
              onClick={() => onEnter(c)}
              disabled={entering !== null}
              className="text-sm bg-purple-600 text-white px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
            >
              {entering === c.id ? 'Entrando...' : 'Entrar como soporte'}
            </button>
            <button onClick={onMovements} className={secondary}>
              Movimientos ›
            </button>
            <button onClick={() => setEditing(true)} className={secondary}>
              Editar
            </button>
            <button onClick={handleResetPassword} disabled={busy} className={secondary}>
              Nueva contraseña
            </button>
            <button
              onClick={handleToggleActive}
              disabled={busy}
              className={`text-sm px-3 py-2 rounded border disabled:opacity-50 ${
                c.active ? 'border-red-200 text-red-700 hover:bg-red-50' : 'border-green-300 text-green-700 hover:bg-green-50'
              }`}
            >
              {c.active ? 'Suspender' : 'Reactivar'}
            </button>
            {c.canDelete && (
              <button
                onClick={() => {
                  setDeleting((v) => !v)
                  setConfirmName('')
                }}
                disabled={busy}
                className="text-sm px-3 py-2 rounded border border-red-300 text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                Eliminar
              </button>
            )}
          </>
        )}
      </div>

      {!editing && <CampaignAdminTwoFactor campaign={c} onChanged={onChanged} onNewPassword={setCredentials} />}
      {!editing && <CampaignDiscreet campaign={c} onChanged={onChanged} />}

      {deleting && (
        <div className="mt-3 bg-red-50 border border-red-200 rounded p-3 text-sm">
          {c.active ? (
            <p className="text-red-800">
              Primero suspéndela (botón «Suspender»): así nadie la está usando cuando la borres. Después vuelves a «Eliminar».
            </p>
          ) : (
            <>
              <p className="font-medium text-red-800 mb-1">Eliminar «{c.name}»</p>
              <p className="text-xs text-red-700 mb-2">
                Se borran todos sus coordinadores, líderes, afiliados, usuarios y fotos. Antes se guarda un respaldo: durante 30 días la
                puedes traer de vuelta, con sus fotos, desde la pestaña «Respaldos». Lo que ya integraste en otra campaña se queda allá (fue
                una copia).
              </p>
              <label className="text-xs text-red-800 block mb-1">
                Escribe <span className="font-mono font-medium">{c.name}</span> para confirmar:
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={confirmName}
                  onChange={(e) => setConfirmName(e.target.value)}
                  className={`${inputClass} sm:flex-1`}
                  aria-label="Nombre de la campaña para confirmar"
                />
                <button
                  onClick={handleDelete}
                  disabled={busy || confirmName.trim() !== c.name.trim()}
                  className="text-sm bg-red-600 text-white px-4 py-2 rounded hover:bg-red-700 disabled:opacity-50"
                >
                  {busy ? 'Guardando respaldo y eliminando...' : 'Eliminar'}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {credentials && (
        <div className="mt-3 bg-green-50 border border-green-200 rounded p-3 text-sm">
          <p className="font-medium text-green-800 mb-1">Contraseña nueva del responsable:</p>
          <p>
            Usuario: <span className="font-mono font-medium">{credentials.username}</span>
          </p>
          <p>
            Contraseña: <span className="font-mono font-medium">{credentials.password}</span>
          </p>
          <p className="text-xs text-green-700 mt-1">Cópiala ahora: no se vuelve a mostrar.</p>
        </div>
      )}
    </div>
  )
}

export default PlatformDashboard
