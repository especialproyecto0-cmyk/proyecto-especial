import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import StatTile from './charts/StatTile.jsx'
import StackedStatusBar from './charts/StackedStatusBar.jsx'
import { STATUS, formatInt } from './charts/theme.js'
import { pendingActions, percentOf, birthdayHeadline } from '../utils/homeSummary.js'
import { STATUS_LABELS } from '../utils/pedagogyUtils.js'
import { useCampaignHas, useCensusOn } from '../hooks/campaignContext.js'
import BigDownloadAlert from './BigDownloadAlert.jsx'
import NoCensusNotice from './NoCensusNotice.jsx'

function ModuleLink({ target, sub = null, allowedIds, onNavigate, children }) {
  if (!allowedIds.includes(target)) return null
  return (
    <button type="button" onClick={() => onNavigate(target, sub)} className="min-h-11 text-sm text-accent hover:text-accent-hover">
      {children} ›
    </button>
  )
}

// Pantalla de entrada de Admin, Supervisor y Visor: cómo va la campaña y qué
// hay por hacer, con un atajo a cada módulo. Antes el Admin entraba directo a
// Revisión de Fotos (y el Visor a Buscar) sin ver el panorama, y los avisos
// del menú (fotos por validar, censo) solo aparecían después de abrir ese módulo.
//
// allowedIds: pantallas del menú de este rol — los atajos solo llevan ahí.
// onNavigate(id, sub?, query?): ir a una pantalla (sub-pestaña, vista) del menú.
// onSummary: le pasa las cifras al dashboard (para los avisos del menú).
function HomePanel({ allowedIds, onNavigate, onSummary }) {
  // Una campaña Edil no tiene fotos, pedagogía ni llamadas: esas tarjetas no van.
  const hasPhotos = useCampaignHas('photos')
  const hasPedagogy = useCampaignHas('pedagogy')
  const hasCalls = useCampaignHas('calls')
  const censusOn = useCensusOn()
  const [summary, setSummary] = useState(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let cancelled = false
    api
      .get('/lookup/summary')
      .then((res) => {
        if (cancelled) return
        setSummary(res.data)
        onSummary?.(res.data)
      })
      .catch(() => !cancelled && setError(true))
    return () => {
      cancelled = true
    }
  }, [onSummary])

  if (error)
    return (
      <p className="text-sm text-red-600 bg-red-50 rounded-lg px-4 py-3">
        No se pudieron cargar las cifras. Recarga la página para intentar de nuevo.
      </p>
    )
  if (!summary) {
    return (
      <div className="flex justify-center py-16">
        <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
      </div>
    )
  }

  const { structure, census, photos, leaderPedagogy, affiliatePedagogy, calls } = summary
  const pending = pendingActions(summary, allowedIds)
  const crossed = census.found + census.notFound
  // Coordinadores y líderes que cumplen hoy: lleva a Buscar y cumpleaños, directo a esa parte
  const birthdays = allowedIds.includes('search') ? birthdayHeadline(summary.birthdaysToday) : null

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-[28px] sm:text-[34px] leading-tight font-bold tracking-title text-ink">Inicio</h2>
        <p className="text-[15px] sm:text-[17px] text-ink-2 mt-1">Cómo va la campaña y qué queda por hacer.</p>
      </div>

      {/* Solo el Admin (tiene el Historial): alguien descargó muchas personas con celular o dirección */}
      {allowedIds.includes('history') && <BigDownloadAlert onNavigate={onNavigate} />}

      {birthdays && (
        <button
          type="button"
          onClick={() => onNavigate('search', null, { ver: 'cumpleanos' })}
          className="w-full bg-surface rounded-card shadow-card-sm px-5 py-4 flex items-center gap-4 text-left hover:bg-field active:bg-field transition-colors"
        >
          <span aria-hidden="true" className="text-[32px] leading-none shrink-0">
            🎂
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-[17px] font-semibold text-ink">{birthdays.title}</span>
            <span className="block text-[14px] text-ink-2 leading-snug">{birthdays.who}</span>
            <span className="block text-[13px] text-accent mt-0.5">Ver cumpleaños</span>
          </span>
          <span aria-hidden="true" className="text-xl text-ink-2/60 shrink-0">
            ›
          </span>
        </button>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatTile
          label="afiliados"
          value={structure.affiliates}
          detail={censusOn ? `${percentOf(census.found, structure.affiliates)}% ya en el censo` : undefined}
        />
        <StatTile label="líderes" value={structure.leaders} />
        <StatTile label="coordinadores" value={structure.coordinators} />
        <StatTile label="grupos" value={structure.groups} />
      </div>

      <section>
        <h3 className="text-[13px] font-semibold uppercase tracking-wide text-ink-2 px-1 mb-2">Pendientes</h3>
        {pending.length === 0 ? (
          <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink-2">Nada pendiente por ahora.</p>
        ) : (
          <ul className="bg-surface rounded-card shadow-card-sm overflow-hidden divide-y divide-hairline">
            {pending.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onNavigate(p.target, p.sub, p.view ? { vista: p.view } : {})}
                  className="w-full min-h-14 flex items-center gap-3 px-5 py-3 text-left hover:bg-field active:bg-field transition-colors"
                >
                  <span className="font-display text-[22px] font-semibold tracking-title text-ink tabular-nums shrink-0 min-w-[4.5rem]">
                    {formatInt(p.count)}
                  </span>
                  <span className="flex-1 min-w-0 text-[15px] leading-snug text-ink">
                    {p.text}
                    <span className="block text-[13px] text-accent mt-0.5">{p.cta}</span>
                  </span>
                  <span aria-hidden="true" className="text-xl text-ink-2/60 shrink-0">
                    ›
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid md:grid-cols-2 gap-3">
        {/* Sin censo (el Super Admin se lo quitó, punto 67): el aviso en vez de la barra */}
        {!censusOn && <NoCensusNotice compact because="Sin el cruce no se sabe en qué puesto vota cada afiliado." />}
        <div hidden={!censusOn}>
          <StackedStatusBar
            title="Censo"
            subtitle={
              crossed > 0 ? `${percentOf(census.found, crossed)}% de los ya cruzados está en el censo` : 'Todavía no se ha cruzado nadie'
            }
            segments={[
              { label: 'En censo', value: census.found, color: STATUS.good },
              { label: 'No encontrado', value: census.notFound, color: STATUS.critical },
              { label: 'Sin cruzar', value: census.notCrossed, color: STATUS.muted },
            ]}
          />
          <div className="flex flex-wrap gap-x-4 px-1">
            <ModuleLink target="census" allowedIds={allowedIds} onNavigate={onNavigate}>
              Censo electoral
            </ModuleLink>
            <ModuleLink target="reports" allowedIds={allowedIds} onNavigate={onNavigate}>
              Informes
            </ModuleLink>
          </div>
        </div>

        {hasPhotos && (
          <div>
            <StackedStatusBar
              title="Fotos"
              subtitle="Verificación fotográfica de los afiliados"
              segments={[
                { label: 'Aprobada', value: photos.approved, color: STATUS.good },
                { label: 'Por validar', value: photos.uploaded, color: STATUS.warning },
                { label: 'Rechazada', value: photos.rejected, color: STATUS.critical },
                { label: 'Sin subir', value: photos.pending, color: STATUS.muted },
              ]}
            />
            <div className="flex flex-wrap gap-x-4 px-1">
              <ModuleLink target="review" allowedIds={allowedIds} onNavigate={onNavigate}>
                Revisión de fotos
              </ModuleLink>
              <ModuleLink target="graphs" allowedIds={allowedIds} onNavigate={onNavigate}>
                Gráficas
              </ModuleLink>
            </div>
          </div>
        )}

        {hasPedagogy && (
          <div>
            <StackedStatusBar
              title="Pedagogía de líderes"
              subtitle="Resultado de la última visita a cada líder"
              segments={[
                { label: STATUS_LABELS.ok, value: leaderPedagogy.ok, color: STATUS.good },
                { label: STATUS_LABELS.revisit, value: leaderPedagogy.revisit, color: STATUS.warning },
                { label: 'Marcado para eliminar', value: leaderPedagogy.flagged, color: STATUS.critical },
                { label: 'Sin visitar', value: leaderPedagogy.notVisited, color: STATUS.muted },
              ]}
            />
            <div className="flex flex-wrap gap-x-4 px-1">
              <ModuleLink target="pedagogy" sub="leaders" allowedIds={allowedIds} onNavigate={onNavigate}>
                Pedagogía de líderes
              </ModuleLink>
              <ModuleLink target="pedagogy" sub="affiliates" allowedIds={allowedIds} onNavigate={onNavigate}>
                Pedagogía de afiliados ({formatInt(affiliatePedagogy.flagged)} marcados)
              </ModuleLink>
            </div>
          </div>
        )}

        {hasCalls && (
          <div className="bg-surface rounded-card shadow-card-sm p-4 sm:p-5">
            <h3 className="text-[17px] font-semibold text-ink">Llamadas</h3>
            <p className="text-[13px] text-ink-2 mb-3">Contacto telefónico con los afiliados</p>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <p className="font-display text-[22px] font-semibold tracking-title text-ink">{formatInt(calls.total)}</p>
                <p className="text-[13px] text-ink-2">llamadas hechas</p>
              </div>
              <div>
                <p className="font-display text-[22px] font-semibold tracking-title text-ink">{formatInt(calls.affiliatesCalled)}</p>
                <p className="text-[13px] text-ink-2">{percentOf(calls.affiliatesCalled, structure.affiliates)}% de los afiliados</p>
              </div>
              <div>
                <p className="font-display text-[22px] font-semibold tracking-title text-ink">{formatInt(calls.confirmed)}</p>
                <p className="text-[13px] text-ink-2">confirmados</p>
              </div>
            </div>
            <div className="mt-3">
              <ModuleLink target="calls" allowedIds={allowedIds} onNavigate={onNavigate}>
                Llamadas
              </ModuleLink>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default HomePanel
