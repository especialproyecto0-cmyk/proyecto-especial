import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import SubTabs from './SubTabs.jsx'
import { showError } from '../utils/notice.js'
import { dayLabel, daysUntil } from '../utils/transport.js'
import { Badge, inputClass } from './transportUi.jsx'

const TransportPointsTab = lazy(() => import('./TransportPointsTab.jsx'))
const TransportCoordinatorsTab = lazy(() => import('./TransportCoordinatorsTab.jsx'))
const TransportTrustedTab = lazy(() => import('./TransportTrustedTab.jsx'))
const TransportLiveTab = lazy(() => import('./TransportLiveTab.jsx'))
const TransportWalkPanel = lazy(() => import('./TransportWalkPanel.jsx'))
const TransportPlacesPanel = lazy(() => import('./TransportPlacesPanel.jsx'))

// Admin › Transporte (ver docs/adr/0002): el día de elecciones arriba y las
// pestañas de la planeación (Puntos, Carros por coordinador, Carros
// recomendados), «El día» en vivo, la «Distancia al puesto» a pie y los «Puestos de
// votación» (punto 44; esas dos solo sin modo cliente: usan Google). El Visor lo
// mira todo sin cambiar nada.
export default function TransportHome({ readOnly, clientMode, subTab, onSelectSubTab }) {
  const [settings, setSettings] = useState(null)
  const [editingDay, setEditingDay] = useState(false)
  const [day, setDay] = useState('')
  const [saving, setSaving] = useState(false)

  const loadSettings = useCallback(() => {
    api
      .get('/transport/plan/settings')
      .then((r) => setSettings(r.data))
      .catch((err) => showError('No se pudo cargar Transporte', err))
  }, [])
  useEffect(() => {
    loadSettings()
  }, [loadSettings])

  const tabs = [
    { id: 'points', label: 'Puntos' },
    { id: 'coordinators', label: 'Carros por coordinador' },
    { id: 'trusted', label: 'Carros recomendados' },
    { id: 'day', label: 'El día' },
    ...(clientMode
      ? []
      : [
          { id: 'distance', label: 'Distancia al puesto' },
          { id: 'places', label: 'Puestos de votación' },
        ]),
  ]
  const tab = tabs.some((t) => t.id === subTab) ? subTab : 'points'

  async function saveDay() {
    setSaving(true)
    try {
      const r = await api.patch('/transport/plan/settings', { electionDay: day || null })
      setSettings(r.data)
      setEditingDay(false)
    } catch (err) {
      showError('No se pudo guardar el día', err)
    } finally {
      setSaving(false)
    }
  }

  const left = daysUntil(settings?.electionDay)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[240px]">
          <h1 className="font-display text-[24px] font-bold text-ink">Transporte</h1>
          {settings &&
            (editingDay ? (
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <label htmlFor="transport-day" className="text-[14px] text-ink-2">
                  Día de elecciones
                </label>
                <input
                  id="transport-day"
                  type="date"
                  value={day}
                  onChange={(e) => setDay(e.target.value)}
                  className={`${inputClass} w-auto`}
                />
                <button
                  type="button"
                  disabled={saving}
                  onClick={saveDay}
                  className="min-h-[40px] rounded-full bg-accent px-4 text-[14px] font-semibold text-white disabled:opacity-50"
                >
                  {saving ? 'Guardando…' : 'Guardar'}
                </button>
                <button type="button" onClick={() => setEditingDay(false)} className="min-h-[40px] px-2 text-[14px] text-ink-2">
                  Cancelar
                </button>
              </div>
            ) : (
              <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[14px] text-ink-2">
                {settings.electionDay ? (
                  <>
                    Día de elecciones: <b className="text-ink">{dayLabel(settings.electionDay)}</b>
                    {left > 0 && <Badge tone="blue">Faltan {left === 1 ? '1 día' : `${left} días`}</Badge>}
                    {left === 0 && <Badge tone="ok">Es hoy</Badge>}
                    {left < 0 && <Badge>Ya pasó</Badge>}
                  </>
                ) : (
                  <span className="font-semibold text-bad">Falta poner el día de elecciones</span>
                )}
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      setDay(settings.electionDay ?? '')
                      setEditingDay(true)
                    }}
                    className="font-semibold text-accent hover:underline"
                  >
                    {settings.electionDay ? 'Cambiar' : 'Ponerlo'}
                  </button>
                )}
              </p>
            ))}
        </div>
      </div>

      <SubTabs tabs={tabs} active={tab} onSelect={onSelectSubTab} />

      <Suspense fallback={<p className="text-[14px] text-ink-2">Cargando…</p>}>
        {tab === 'points' && <TransportPointsTab readOnly={readOnly} settings={settings} onGo={onSelectSubTab} />}
        {tab === 'coordinators' && <TransportCoordinatorsTab readOnly={readOnly} />}
        {tab === 'trusted' && <TransportTrustedTab readOnly={readOnly} settings={settings} onSettings={setSettings} />}
        {tab === 'day' && <TransportLiveTab readOnly={readOnly} />}
        {tab === 'distance' && <TransportWalkPanel readOnly={readOnly} onOpenPlaces={() => onSelectSubTab('places')} />}
        {tab === 'places' && <TransportPlacesPanel readOnly={readOnly} />}
      </Suspense>
    </div>
  )
}
