import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import useShowMore from '../hooks/useShowMore.js'
import { ShowMoreButton } from './ListControls.jsx'
import { BottomBar } from './platformShared.jsx'
import { ROLE_LABEL, invalidReasonText, conflictTexts, outcomeLabel } from '../utils/platformItems.js'
import { exportToExcel, todayStamp } from '../utils/reportUtils.js'
import { IntegratingCover } from './IntegrationProgress.jsx'
import { titleCaseName } from '../utils/homeSummary.js'

const fmt = (n) => n.toLocaleString('es-CO')
const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`

// "1 coordinador, 4 líderes y 143 afiliados"
function totalsText(t) {
  const parts = [
    t.coordinators && plural(t.coordinators, 'coordinador', 'coordinadores'),
    t.leaders && plural(t.leaders, 'líder', 'líderes'),
    t.affiliates && plural(t.affiliates, 'afiliado', 'afiliados'),
  ].filter(Boolean)
  if (parts.length <= 1) return parts[0] ?? 'nadie'
  return `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}`
}

// Paso 3 de Integrar específico: la vista previa del servidor (no cambia
// nada), los que ya están con otro (se decide uno por uno: por defecto se
// quedan donde están), cómo queda el destino, y el botón para integrar.
function IntegrateReviewStep({ source, destination, body, bring, onBring, onBack, onIntegrated, onStartOver }) {
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(null)
  const [integrating, setIntegrating] = useState(false)
  const bodyKey = JSON.stringify(body)

  useEffect(() => {
    if (done) return
    let alive = true
    const timer = setTimeout(() => {
      setBusy(true)
      setError('')
      api
        .post('/platform/integrate/selected/preview', JSON.parse(bodyKey))
        .then((res) => alive && setPreview(res.data))
        .catch((err) => alive && setError(err.response?.data?.message || 'No se pudo calcular la vista previa'))
        .finally(() => alive && setBusy(false))
    }, 200)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [bodyKey, done])

  async function handleIntegrate() {
    setIntegrating(true)
    setError('')
    try {
      const res = await api.post('/platform/integrate/selected', body)
      setDone(res.data)
      onIntegrated?.()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo integrar')
    } finally {
      setIntegrating(false)
    }
  }

  function decide(cedula, value) {
    const next = new Set(bring)
    if (value === 'bring') next.add(cedula)
    else next.delete(cedula)
    onBring(next)
  }

  if (done) return <IntegrateDone result={done} source={source} destination={destination} onStartOver={onStartOver} />

  if (!preview) {
    return (
      <div className="bg-white rounded-lg shadow p-4 text-sm">
        {error ? <p className="text-red-600">{error}</p> : <p className="text-gray-500">Calculando qué pasaría...</p>}
        <button type="button" onClick={onBack} className="mt-3 text-sm text-purple-700 hover:underline">
          ← Atrás
        </button>
      </div>
    )
  }

  const { counts } = preview
  const nothing = preview.changes === 0

  return (
    <div className="space-y-4">
      {integrating && <IntegratingCover source={source.name} destination={destination.name} />}
      <div className="bg-white rounded-lg shadow p-4 space-y-4">
        <div>
          <p className="font-medium text-gray-800 text-lg">
            Vas a llevar {totalsText(preview.totals)} a «{destination.name}»
          </p>
          <p className="text-sm text-gray-500">Todavía no se ha cambiado nada. Revisa y confirma abajo.</p>
        </div>
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <Tile tone="green" value={counts.new} label={counts.new === 1 ? 'entra nuevo' : 'entran nuevos'} />
          <Tile tone="gray" value={counts.already} label="ya estaban ahí, igual" />
          <Tile tone="amber" value={counts.conflicts} label="ya son de otro: decides tú" />
        </div>
      </div>

      {preview.invalid.length > 0 && (
        <section className="bg-white rounded-lg shadow overflow-hidden border border-red-200">
          <h3 className="px-4 py-2.5 bg-red-50 text-sm font-semibold text-red-800">No pueden entrar ({preview.invalid.length})</h3>
          <ul className="divide-y divide-gray-100">
            {preview.invalid.map((i) => (
              <li key={`${i.role}-${i.cedula}`} className="px-4 py-2 text-sm">
                <span className="font-medium text-gray-800">{titleCaseName(i.name)}</span>{' '}
                <span className="text-gray-600">· {invalidReasonText(i, source.name)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {preview.conflicts.length > 0 && (
        <Conflicts
          conflicts={preview.conflicts}
          total={counts.conflicts}
          bring={bring}
          onDecide={decide}
          onBring={onBring}
          destination={destination}
        />
      )}

      <section className="bg-white rounded-lg shadow overflow-hidden">
        <h3 className="px-4 py-2.5 border-b border-gray-200 text-sm font-semibold text-gray-800">Así queda en «{destination.name}»</h3>
        <Landing landing={preview.landing} />
        <PeopleLists preview={preview} />
      </section>

      <p className="text-xs text-blue-900 bg-blue-50 border border-blue-200 rounded-lg px-4 py-3">
        Antes de integrar se guarda un respaldo de «{destination.name}». Si algo no queda bien, el Super Admin lo restaura en Respaldos.
      </p>

      {error && <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2">{error}</p>}

      <BottomBar>
        <button
          type="button"
          onClick={onBack}
          disabled={integrating}
          className="border border-gray-500 text-white text-sm px-4 py-2.5 rounded-lg hover:bg-gray-700 shrink-0 disabled:opacity-50"
        >
          ← Atrás
        </button>
        <p className="text-xs text-gray-300 basis-full sm:basis-auto sm:flex-1 min-w-0 order-first sm:order-none">
          {busy
            ? 'Recalculando...'
            : nothing
              ? 'Ya está todo así: integrar no cambiaría nada.'
              : [
                  `Entran ${fmt(counts.new)}`,
                  counts.moved && `${fmt(counts.moved)} se ${counts.moved === 1 ? 'trae' : 'traen'} de otro`,
                  counts.kept &&
                    `${fmt(counts.kept)} se ${counts.kept === 1 ? 'queda' : 'quedan'} donde ${counts.kept === 1 ? 'está' : 'están'}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
        </p>
        <button
          type="button"
          onClick={handleIntegrate}
          disabled={busy || integrating || nothing}
          className="bg-green-700 text-white text-sm font-semibold px-4 py-2.5 rounded-lg hover:bg-green-800 disabled:opacity-50 shrink-0"
        >
          {integrating ? 'Integrando...' : `Integrar en «${destination.name}»`}
        </button>
      </BottomBar>
    </div>
  )
}

function Tile({ tone, value, label }) {
  const styles = {
    green: 'border-green-200 bg-green-50 text-green-800',
    gray: 'border-gray-200 bg-gray-50 text-gray-700',
    amber: 'border-amber-300 bg-amber-50 text-amber-900',
  }
  return (
    <div className={`border rounded-lg p-2.5 sm:p-3 ${styles[tone]}`}>
      <p className="text-xl sm:text-2xl font-bold">{fmt(value)}</p>
      <p className="text-xs">{label}</p>
    </div>
  )
}

function Conflicts({ conflicts, total, bring, onDecide, onBring, destination }) {
  const { visible, remaining, showMore } = useShowMore(conflicts, 'conflicts')
  return (
    <section className="bg-white rounded-lg shadow overflow-hidden border border-amber-300">
      <div className="px-4 py-3 bg-amber-50 border-b border-amber-200">
        <h3 className="text-sm font-semibold text-amber-900">
          Ya son de otro en «{destination.name}» ({fmt(total)})
        </h3>
        <p className="text-xs text-amber-900 mt-0.5">
          Por defecto se quedan donde están. Si traes a un afiliado, el líder que lo pierde queda en el reporte de Cruces.
        </p>
        {conflicts.length > 1 && (
          <div className="flex flex-wrap gap-3 mt-2">
            <button type="button" onClick={() => onBring(new Set())} className="text-xs text-amber-900 underline">
              Dejar a todos donde están
            </button>
            <button
              type="button"
              onClick={() => onBring(new Set([...bring, ...conflicts.map((c) => c.cedula)]))}
              className="text-xs text-amber-900 underline"
            >
              Traerlos a todos
            </button>
          </div>
        )}
      </div>
      <ul className="divide-y divide-gray-100">
        {visible.map((c) => {
          const t = conflictTexts(c)
          const value = bring.has(c.cedula) ? 'bring' : 'keep'
          return (
            <li key={`${c.role}-${c.cedula}`} className="px-4 py-3 flex flex-col md:flex-row md:items-center gap-2">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-gray-800">
                  {titleCaseName(c.name)}{' '}
                  <span className="font-normal text-xs text-gray-500">
                    · {ROLE_LABEL[c.role]} · CC {c.cedula}
                  </span>
                </p>
                <p className="text-xs text-gray-600">{t.what}</p>
              </div>
              <fieldset className="flex rounded-lg border border-gray-300 overflow-hidden shrink-0">
                <legend className="sr-only">Qué hacer con {titleCaseName(c.name)}</legend>
                {[
                  ['keep', t.keep],
                  ['bring', t.bring],
                ].map(([v, label], i) => (
                  <label
                    key={v}
                    className={`flex items-center gap-1.5 px-3 py-2 text-xs cursor-pointer ${i ? 'border-l border-gray-300' : ''} ${
                      value === v ? 'bg-purple-100 text-purple-900 font-semibold' : 'text-gray-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name={`decision-${c.role}-${c.cedula}`}
                      checked={value === v}
                      onChange={() => onDecide(c.cedula, v)}
                      className="accent-purple-600"
                    />
                    {label}
                  </label>
                ))}
              </fieldset>
            </li>
          )
        })}
      </ul>
      {remaining > 0 && (
        <div className="px-4 py-2">
          <ShowMoreButton remaining={remaining} onClick={showMore} />
        </div>
      )}
      {total > conflicts.length && (
        <p className="px-4 py-2 text-xs text-gray-500">
          Se muestran los primeros {fmt(conflicts.length)}; los demás se quedan donde están.
        </p>
      )}
    </section>
  )
}

const STATUS = {
  new: ['nuevo', 'bg-green-100 text-green-800'],
  moved: ['se trae', 'bg-amber-100 text-amber-900'],
  existing: ['ya existe', 'bg-gray-100 text-gray-600'],
}

function Badge({ status }) {
  const [label, cls] = STATUS[status] ?? STATUS.existing
  return <span className={`ml-2 text-xs rounded-full px-2 py-0.5 ${cls}`}>{label}</span>
}

// Grupo › coordinador › líder, con lo que llega a cada uno.
export function Landing({ landing }) {
  if (landing.length === 0) return <p className="px-4 py-3 text-sm text-gray-500">No entra nadie nuevo.</p>
  return (
    <div className="px-4 py-3 space-y-3 text-sm">
      {landing.map((g) => (
        <div key={g.code ?? 'sin-grupo'}>
          <p className="font-semibold text-gray-800">
            {g.isNew ? `Grupo nuevo «${g.name}»` : g.name}
            <span
              className={`ml-2 text-xs font-normal rounded-full px-2 py-0.5 ${g.isNew ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}`}
            >
              {g.isNew ? 'se crea' : 'ya existe'}
            </span>
          </p>
          <div className="ml-2 pl-4 border-l-2 border-gray-200 mt-1 space-y-1.5">
            {g.coordinators.map((c) => (
              <div key={c.cedula}>
                <p className="text-gray-800">
                  <span className="font-medium">{titleCaseName(c.name)}</span> · coordinador
                  <Badge status={c.status} />
                </p>
                {c.leaders.length > 0 && (
                  <ul className="ml-2 pl-4 border-l-2 border-gray-200 mt-1 space-y-1 text-gray-700">
                    {c.leaders.map((l) => (
                      <li key={l.cedula}>
                        {titleCaseName(l.name)}
                        {l.cedula === c.cedula ? ' (la misma persona)' : ''} · líder
                        {l.affiliatesIn > 0 && (
                          <span className="text-gray-600"> · recibe {plural(l.affiliatesIn, 'afiliado', 'afiliados')}</span>
                        )}
                        <Badge status={l.status} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function PeopleLists({ preview }) {
  const [open, setOpen] = useState(null)
  const lists = [
    ['new', `Ver los ${fmt(preview.counts.new)} que entran`, preview.newPeople, preview.counts.new],
    ['already', `Ver los ${fmt(preview.counts.already)} que ya estaban`, preview.alreadyPeople, preview.counts.already],
  ].filter(([, , , n]) => n > 0)
  if (lists.length === 0) return null
  const current = lists.find(([id]) => id === open)
  return (
    <div className="px-4 py-3 border-t border-gray-100">
      <div className="flex flex-wrap gap-4">
        {lists.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setOpen(open === id ? null : id)}
            className="text-sm text-purple-700 hover:underline"
          >
            {open === id ? '▾' : '▸'} {label}
          </button>
        ))}
      </div>
      {current && (
        <ul className="mt-2 max-h-72 overflow-y-auto divide-y divide-gray-100 text-sm border border-gray-200 rounded-lg">
          {current[2].map((p) => (
            <li key={`${p.role}-${p.cedula}`} className="px-3 py-1.5">
              <span className="text-gray-800">{titleCaseName(p.name)}</span>{' '}
              <span className="text-xs text-gray-500">
                · {ROLE_LABEL[p.role]} · con {p.toName}
              </span>
            </li>
          ))}
          {current[3] > current[2].length && (
            <li className="px-3 py-1.5 text-xs text-gray-500">
              y {fmt(current[3] - current[2].length)} más (todos salen en el Excel del resultado)
            </li>
          )}
        </ul>
      )}
    </div>
  )
}

function IntegrateDone({ result, source, destination, onStartOver }) {
  const { counts } = result
  const byRole = (role) => result.detail.filter((p) => p.role === role && p.outcome === 'new').length
  function downloadDetail() {
    exportToExcel(
      result.detail.map((p) => ({
        Nombre: p.name,
        Cédula: p.cedula,
        Papel: ROLE_LABEL[p.role],
        'Queda con': p.outcome === 'kept' ? p.fromName : p.toName,
        'Qué pasó': outcomeLabel(p.outcome),
        'Estaba con': p.outcome === 'moved' ? p.fromName : '',
      })),
      'Integración',
      `integracion_${todayStamp()}.xlsx`,
    )
  }
  return (
    <div className="space-y-4">
      <div className="bg-white rounded-lg shadow p-5 space-y-4">
        <div className="flex items-center gap-3">
          <span
            className="w-11 h-11 rounded-full bg-green-100 text-green-700 flex items-center justify-center text-xl shrink-0"
            aria-hidden="true"
          >
            ✓
          </span>
          <div>
            <p className="text-lg font-semibold text-gray-800">
              Listo: {plural(counts.new, 'persona nueva', 'personas nuevas')} en «{destination.name}»
            </p>
            <p className="text-sm text-gray-500">En «{source.name}» no cambió nada.</p>
          </div>
        </div>
        <ul className="space-y-1.5 text-sm text-gray-700">
          <li>
            Entraron {totalsText({ coordinators: byRole('coordinator'), leaders: byRole('leader'), affiliates: byRole('affiliate') })}.
          </li>
          {counts.moved > 0 && (
            <li>{plural(counts.moved, 'persona se trajo', 'personas se trajeron')} de otro (el anterior queda en Cruces).</li>
          )}
          {counts.kept > 0 && <li>{plural(counts.kept, 'persona se quedó', 'personas se quedaron')} donde estaba.</li>}
          {counts.already > 0 && <li>{plural(counts.already, 'ya estaba', 'ya estaban')} ahí.</li>}
          {result.autoCross && <li>Los afiliados que entraron sin cruzar se están cruzando con el censo.</li>}
          {result.photos > 0 && (
            <li>
              📷 Se están copiando {plural(result.photos, 'foto', 'fotos')} de «{source.name}» (de quien aquí no tenía). Toma unos minutos;
              si alguna no queda, integrar otra vez la completa.
            </li>
          )}
          <li>Antes de integrar se guardó un respaldo de «{destination.name}».</li>
        </ul>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onStartOver}
            className="bg-purple-600 text-white text-sm font-semibold px-4 py-2.5 rounded-lg hover:bg-purple-700"
          >
            Llevar más gente
          </button>
          <button
            type="button"
            onClick={downloadDetail}
            className="border border-gray-300 text-gray-700 text-sm px-4 py-2.5 rounded-lg hover:bg-gray-50"
          >
            Descargar el detalle (Excel)
          </button>
        </div>
      </div>
      <section className="bg-white rounded-lg shadow overflow-hidden">
        <h3 className="px-4 py-2.5 border-b border-gray-200 text-sm font-semibold text-gray-800">Así quedó en «{destination.name}»</h3>
        <Landing landing={result.landing} />
      </section>
    </div>
  )
}

export default IntegrateReviewStep
