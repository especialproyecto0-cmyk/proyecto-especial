import { useState, useMemo, useEffect } from 'react'
import api from '../api/axios.js'
import { FormatsBar, SaveFormatBar } from './ReportFormats.jsx'
import { FORMAT_PARAMS, applyFormat, canSaveFormats } from '../utils/reportFormats.js'
import GeneralAffiliatesReport from './GeneralAffiliatesReport.jsx'
import useUrlTab from '../hooks/useUrlTab.js'
import { SORT_PARAMS } from '../hooks/useReportSort.js'
import useActiveTabInView from '../hooks/useActiveTabInView.js'
import { REPORT_CATALOG } from '../utils/reportCatalog.js'
import { GUIDE_SCOPES, GUIDE_NEEDS, guideResults } from '../utils/reportGuide.js'
import CredentialsReport from './CredentialsReport.jsx'
import CoordinatorsReport from './CoordinatorsReport.jsx'
import LeadersReport from './LeadersReport.jsx'
import CoordinatorFullReport from './CoordinatorFullReport.jsx'
import ClaimsSystemReport from './ClaimsSystemReport.jsx'
import GeneralSummaryReport from './GeneralSummaryReport.jsx'
import DistributionReport from './DistributionReport.jsx'
import CoordinatorLocalityReport from './CoordinatorLocalityReport.jsx'
import CoordinatorVotingReport from './CoordinatorVotingReport.jsx'
import NotFoundReport from './NotFoundReport.jsx'
import CoordinatorTotalsReport from './CoordinatorTotalsReport.jsx'
import CampaignSummaryReport from './CampaignSummaryReport.jsx'
import DetailedRosterReport from './DetailedRosterReport.jsx'
import PersonSheetsReport from './PersonSheetsReport.jsx'
import DirectoryReport from './DirectoryReport.jsx'
import ConsolidatedReport from './ConsolidatedReport.jsx'
import BirthdayReport from './BirthdayReport.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import { showError } from '../utils/notice.js'
import { useCensusOn } from '../hooks/campaignContext.js'
import NoCensusNotice from './NoCensusNotice.jsx'

// Los informes que solo son del cruce con el censo (puesto, localidad, no encontrados): sin censo
// (punto 67) no tienen nada que mostrar
const CENSUS_ONLY_REPORTS = new Set(['distribution', 'locality', 'byCoordinatorVoting', 'notfound'])

const RECENT_KEY = 'reports_recent'
const MAX_RECENT = 4

function ChartBarIcon(props) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" {...props}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 3v18h18M8 17V10m5 7V6m5 11v-4" />
    </svg>
  )
}

function ListIcon(props) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" {...props}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
    </svg>
  )
}

function IdCardIcon(props) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" {...props}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="9" cy="12" r="2" />
      <path strokeLinecap="round" d="M15 10h3M15 14h3M6 17c.5-1.5 1.8-2 3-2s2.5.5 3 2" />
    </svg>
  )
}

function AlertTriangleIcon(props) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" {...props}>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 9v4m0 4h.01M10.29 3.86 1.82 18a1 1 0 0 0 .86 1.5h18.64a1 1 0 0 0 .86-1.5L13.71 3.86a1 1 0 0 0-1.72 0Z"
      />
    </svg>
  )
}

function SearchIcon(props) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" {...props}>
      <circle cx="11" cy="11" r="7" />
      <path strokeLinecap="round" d="m20 20-3.5-3.5" />
    </svg>
  )
}

const CATEGORY_ICONS = {
  totals: ChartBarIcon,
  detailed: ListIcon,
  master: IdCardIcon,
  quality: AlertTriangleIcon,
}

const REPORT_COMPONENTS = {
  campaignSummary: CampaignSummaryReport,
  summary: GeneralSummaryReport,
  coordinatorTotals: CoordinatorTotalsReport,
  coordinators: CoordinatorsReport,
  fullCoordinator: CoordinatorFullReport,
  distribution: DistributionReport,
  locality: CoordinatorLocalityReport,
  byCoordinatorVoting: CoordinatorVotingReport,
  affiliates: GeneralAffiliatesReport,
  leaders: LeadersReport,
  detailedRoster: DetailedRosterReport,
  personSheets: PersonSheetsReport,
  directory: DirectoryReport,
  consolidated: ConsolidatedReport,
  birthdays: BirthdayReport,
  credentials: CredentialsReport,
  claims: ClaimsSystemReport,
  notfound: NotFoundReport,
}

const CATEGORIES = REPORT_CATALOG.map((cat) => ({
  ...cat,
  Icon: CATEGORY_ICONS[cat.id],
  reports: cat.reports.map((r) => ({ ...r, Component: REPORT_COMPONENTS[r.id] })),
}))

function normalize(text) {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
}

function loadRecent() {
  try {
    const raw = localStorage.getItem(RECENT_KEY)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

function saveRecent(ids) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(ids))
  } catch {
    // localStorage puede fallar (privado, cuota llena) — no es crítico, solo se pierde el atajo de "recientes"
  }
}

function ReportCard({ report, active, onSelect }) {
  const isAlert = report.accent === 'red'
  return (
    <button
      onClick={() => onSelect(report)}
      className={`text-left border rounded-lg p-3 transition-colors ${
        active
          ? isAlert
            ? 'border-red-400 bg-red-50 ring-1 ring-red-300'
            : 'border-purple-400 bg-purple-50 ring-1 ring-purple-300'
          : isAlert
            ? 'border-red-200 bg-red-50/40 hover:border-red-300'
            : 'border-gray-200 bg-white hover:border-purple-300'
      }`}
    >
      <div className="flex items-start gap-2">
        <report.Icon className={`w-4 h-4 mt-0.5 shrink-0 ${isAlert ? 'text-red-500' : 'text-purple-500'}`} />
        <div className="min-w-0">
          <p className={`text-sm font-medium ${isAlert ? 'text-red-800' : 'text-gray-800'}`}>{report.label}</p>
          <p className="text-xs text-gray-500 mt-0.5">{report.description}</p>
        </div>
      </div>
    </button>
  )
}

function Chip({ active, onClick, children }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
        active ? 'bg-purple-600 text-white border-purple-600' : 'bg-white text-gray-600 border-gray-200 hover:border-purple-300'
      }`}
    >
      {children}
    </button>
  )
}

// "¿Qué informe necesito?" — dos preguntas que sugieren cuál de los informes
// existentes usar (ver utils/reportGuide.js). No cambia ningún informe.
function ReportGuide({ allReports, activeReportId, onSelect }) {
  const [scope, setScope] = useState(null)
  const [need, setNeed] = useState(null)
  const availableIds = allReports.map((r) => r.id)
  const suggestions = guideResults(scope, need, availableIds).map((id) => allReports.find((r) => r.id === id))

  return (
    <section className="bg-purple-50/60 border border-purple-100 rounded-lg p-3 mb-4">
      <p className="text-sm font-medium text-gray-800 mb-2">¿Qué informe necesito?</p>
      <div className="flex flex-wrap items-center gap-1.5 mb-2">
        <span className="text-xs text-gray-500 w-24 shrink-0">¿De quién?</span>
        {GUIDE_SCOPES.map((o) => (
          <Chip key={o.id} active={scope === o.id} onClick={() => setScope(scope === o.id ? null : o.id)}>
            {o.label}
          </Chip>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-gray-500 w-24 shrink-0">¿Qué necesitas?</span>
        {GUIDE_NEEDS.map((o) => (
          <Chip key={o.id} active={need === o.id} onClick={() => setNeed(need === o.id ? null : o.id)}>
            {o.label}
          </Chip>
        ))}
      </div>
      {suggestions.length > 0 && (
        <div className="mt-3">
          <p className="text-xs text-gray-500 mb-1.5">Te sirve{suggestions.length > 1 ? 'n' : ''}:</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {suggestions.map((r) => (
              <ReportCard key={r.id} report={r} active={activeReportId === r.id} onSelect={onSelect} />
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

// hideReportIds: para el rol Supervisor (acceso a Informes, pero no a
// Credenciales) — quita esos informes puntuales de las categorías, y la
// categoría entera si se queda sin ninguno (ej. "Listados Maestros").
function ReportsPanel({ hideReportIds = [] }) {
  // Preguntas en una ventana de la app, no la del navegador
  const [confirm, confirmDialog] = useConfirm()
  // Si el Super Admin le quitó el censo a la campaña (punto 67)
  const censusOn = useCensusOn()
  const categories = useMemo(() => {
    if (hideReportIds.length === 0) return CATEGORIES
    return CATEGORIES.map((cat) => ({ ...cat, reports: cat.reports.filter((r) => !hideReportIds.includes(r.id)) })).filter(
      (cat) => cat.reports.length > 0,
    )
  }, [hideReportIds])
  const allReports = useMemo(
    () =>
      categories.flatMap((cat) => cat.reports.map((r) => ({ ...r, categoryId: cat.id, categoryLabel: cat.label, accent: cat.accent, Icon: cat.Icon }))),
    [categories],
  )

  // El informe abierto vive en la URL (#/informes?informe=cruces): Atrás vuelve
  // al informe anterior, y recargar o compartir el link abre el mismo. La
  // categoría se deduce del informe.
  const reportSlugs = useMemo(() => Object.fromEntries(allReports.map((r) => [r.id, r.slug])), [allReports])
  // El orden (y el tipo del Directorio, la agrupación del Consolidado, la vista de Cumpleaños) es de cada informe: al cambiar de informe se suelta.
  const [activeReportId, setActiveReportId] = useUrlTab('informe', reportSlugs, categories[0].reports[0].id, [
    ...SORT_PARAMS,
    ...FORMAT_PARAMS.filter((p) => !SORT_PARAMS.includes(p)),
  ])
  const [search, setSearch] = useState('')
  const [recentIds, setRecentIds] = useState(loadRecent)
  const [formats, setFormats] = useState([])
  const [appliedFormat, setAppliedFormat] = useState(null)

  // Formatos del equipo (los sugeridos vienen con EVE)
  function loadFormats() {
    api
      .get('/report-formats')
      .then((res) => setFormats(res.data))
      .catch(() => setFormats([]))
  }
  useEffect(loadFormats, [])

  const activeReport = allReports.find((r) => r.id === activeReportId) || allReports[0]
  const ActiveComponent = activeReport.Component
  const activeCategory = activeReport.categoryId
  const categoryRowRef = useActiveTabInView(activeCategory)

  // Con texto en el buscador, se busca en TODOS los informes sin importar
  // categoría — así no hay que saber de antemano en qué categoría vive.
  const searchResults = useMemo(() => {
    const q = normalize(search.trim())
    if (!q) return null
    return allReports.filter(
      (r) => normalize(r.label).includes(q) || normalize(r.description).includes(q) || normalize(r.categoryLabel).includes(q),
    )
  }, [search, allReports])

  const recentReports = useMemo(() => recentIds.map((id) => allReports.find((r) => r.id === id)).filter(Boolean), [recentIds, allReports])

  function rememberRecent(report) {
    setRecentIds((prev) => {
      const next = [report.id, ...prev.filter((id) => id !== report.id)].slice(0, MAX_RECENT)
      saveRecent(next)
      return next
    })
  }

  function selectReport(report) {
    setActiveReportId(report.id)
    setSearch('')
    setAppliedFormat(null)
    rememberRecent(report)
  }

  const reportsBySlug = useMemo(() => Object.fromEntries(allReports.map((r) => [r.slug, r])), [allReports])

  function openFormat(format) {
    applyFormat(format)
    setSearch('')
    setAppliedFormat(format.name)
    rememberRecent(reportsBySlug[format.reportSlug])
  }

  async function deleteFormat(format) {
    const ok = await confirm({
      title: `¿Borrar el formato «${format.name}»?`,
      message: 'Deja de salirle a todo el equipo.',
      confirmLabel: 'Borrar',
      danger: true,
    })
    if (!ok) return
    try {
      await api.delete(`/report-formats/${format.id}`)
    } catch (err) {
      showError('No se pudo borrar el formato', err)
    }
    loadFormats()
  }

  function selectCategory(cat) {
    setActiveReportId(cat.reports[0].id)
  }

  const category = categories.find((c) => c.id === activeCategory) || categories[0]
  const visibleReports =
    searchResults ??
    category.reports.map((r) => ({ ...r, categoryId: category.id, categoryLabel: category.label, accent: category.accent, Icon: category.Icon }))

  return (
    <div>
      {confirmDialog}
      <h2 className="text-lg font-bold text-gray-800 mb-1">Informes</h2>
      <p className="text-sm text-gray-600 mb-4">Genera reportes descargables en Excel o PDF, listos para imprimir.</p>

      {!censusOn && (
        <div className="mb-4">
          <NoCensusNotice compact because="Los informes salen sin puesto, mesa ni localidad." />
        </div>
      )}

      <div className="relative mb-4 max-w-md">
        <SearchIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar un informe (ej. censo, cruces, líder)..."
          className="w-full border border-gray-300 rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        />
      </div>

      {!search && <ReportGuide allReports={allReports} activeReportId={activeReport.id} onSelect={selectReport} />}

      <FormatsBar formats={formats} reportsBySlug={reportsBySlug} search={search} onOpen={openFormat} onDelete={deleteFormat} />

      {!search && recentReports.length > 0 && (
        <div className="mb-4">
          <p className="text-xs font-medium text-gray-500 mb-1.5">Usados recientemente</p>
          <div className="flex gap-2 flex-wrap">
            {recentReports.map((r) => (
              <button
                key={r.id}
                onClick={() => selectReport(r)}
                className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                  activeReport.id === r.id ? 'bg-purple-600 text-white border-purple-600' : 'bg-white text-gray-600 border-gray-200 hover:border-purple-300'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {!search && (
        <div ref={categoryRowRef} className="flex gap-1 mb-2 bg-gray-200 rounded-lg p-1 w-fit max-w-full overflow-x-auto [&>button]:shrink-0 [&>button]:whitespace-nowrap">
          {categories.map((cat) => {
            const isActive = activeCategory === cat.id
            const isAlert = cat.accent === 'red'
            return (
              <button
                key={cat.id}
                data-active={isActive}
                onClick={() => selectCategory(cat)}
                className={`flex items-center gap-1.5 text-sm px-4 py-1.5 rounded-md transition-colors ${
                  isActive
                    ? isAlert
                      ? 'bg-red-50 text-red-700 shadow-sm font-medium'
                      : 'bg-white text-gray-800 shadow-sm font-medium'
                    : isAlert
                      ? 'text-red-500 hover:text-red-700'
                      : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                <cat.Icon className="w-4 h-4" />
                {cat.label}
              </button>
            )
          })}
        </div>
      )}

      {!search && <p className="text-xs text-gray-400 mb-3">{category.hint}</p>}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 mb-4">
        {visibleReports.map((r) => (
          <ReportCard key={r.id} report={r} active={activeReport.id === r.id} onSelect={selectReport} />
        ))}
        {searchResults && searchResults.length === 0 && (
          <p className="text-sm text-gray-400 col-span-full py-4 text-center">No hay informes que coincidan con "{search}"</p>
        )}
      </div>

      {appliedFormat && (
        <div className="flex items-start justify-between gap-2 bg-purple-50 border border-purple-200 rounded-lg px-3 py-2 mb-3 text-sm text-purple-900">
          <span>
            Formato <span className="font-medium">«{appliedFormat}»</span> listo — elige los filtros (grupo, coordinador…) y toca Ver PDF o Ver Excel.
          </span>
          <button type="button" onClick={() => setAppliedFormat(null)} className="text-purple-400 hover:text-purple-700 px-1" aria-label="Cerrar aviso">
            ✕
          </button>
        </div>
      )}

      {/* Las fichas no tienen columnas ni orden que guardar: se escoge cada vez */}
      {canSaveFormats() && activeReport?.id !== 'personSheets' && <SaveFormatBar report={activeReport} onSaved={loadFormats} />}

      {/* Sin censo (punto 67): los informes que solo son del cruce dicen por qué no tienen nada */}
      {!censusOn && CENSUS_ONLY_REPORTS.has(activeReport.id) ? (
        <NoCensusNotice because="Sin el cruce no se sabe en qué puesto vota cada afiliado, por eso este informe no tiene datos." />
      ) : (
        <ActiveComponent />
      )}
    </div>
  )
}

export default ReportsPanel
