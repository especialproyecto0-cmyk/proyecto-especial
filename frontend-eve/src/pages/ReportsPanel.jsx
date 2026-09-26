import { useState, useMemo } from 'react'
import GeneralAffiliatesReport from './GeneralAffiliatesReport.jsx'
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

// Reorganizado con la misma lógica que usa Elector para sus 84 informes: agrupar
// por QUÉ TIPO de informe es (totales agregados, listado persona por persona,
// catálogo simple, o algo para corregir datos) en vez de por en qué pantalla
// vieja vivía. Cada informe trae una descripción de una línea — se busca por
// nombre Y por esa descripción, para encontrar el informe sin saber su nombre exacto.
const CATEGORIES = [
  {
    id: 'totals',
    label: 'Totales y Consolidados',
    hint: 'Cifras agregadas — cuántos, no quiénes',
    Icon: ChartBarIcon,
    accent: 'purple',
    reports: [
      {
        id: 'campaignSummary',
        label: 'Totales de la Campaña',
        description: 'Cifras puntuales de toda la operación: válidos en censo, cruces entre líderes, dentro/fuera de Atlántico, en Barranquilla y por localidad. Filtrable por Grupo.',
        Component: CampaignSummaryReport,
      },
      {
        id: 'summary',
        label: 'Resumen General',
        description: 'Cada Coordinador con sus Líderes y afiliados, y cuántos coinciden en el censo.',
        Component: GeneralSummaryReport,
      },
      {
        id: 'coordinatorTotals',
        label: 'Totales por Coordinador',
        description: 'Un Coordinador por fila con su total de afiliados — filtra primero y después exporta.',
        Component: CoordinatorTotalsReport,
      },
      {
        id: 'coordinators',
        label: 'Por Coordinador',
        description: 'Sus Líderes y cuántos afiliados tiene cada uno, con el desglose de verificación.',
        Component: CoordinatorsReport,
      },
      {
        id: 'fullCoordinator',
        label: 'Informe General por Coordinador',
        description: 'Resumen, censo, localidad, puesto, no encontrados y cruces de uno o varios coordinadores en un solo archivo.',
        Component: CoordinatorFullReport,
      },
      {
        id: 'distribution',
        label: 'Distribución por Puesto',
        description: 'Cuántos afiliados hay en cada puesto de votación, municipio, zona o localidad.',
        Component: DistributionReport,
      },
      {
        id: 'locality',
        label: 'Coordinador por Localidad',
        description: 'Los afiliados de cada Coordinador, agrupados por localidad de votación.',
        Component: CoordinatorLocalityReport,
      },
      {
        id: 'byCoordinatorVoting',
        label: 'Por Coordinador (dónde vota)',
        description: 'Cómo se distribuyen los afiliados de cada Coordinador por puesto de votación.',
        Component: CoordinatorVotingReport,
      },
    ],
  },
  {
    id: 'detailed',
    label: 'Listados Detallados',
    hint: 'Persona por persona',
    Icon: ListIcon,
    accent: 'purple',
    reports: [
      {
        id: 'affiliates',
        label: 'General de Afiliados',
        description: 'La cadena completa Coordinador → Líder → Afiliado, con todos sus datos y estado de verificación.',
        Component: GeneralAffiliatesReport,
      },
      {
        id: 'leaders',
        label: 'Por Líder',
        description: 'Lista completa de afiliados de cada líder, con su estado de verificación.',
        Component: LeadersReport,
      },
      {
        id: 'detailedRoster',
        label: 'Detallado de Planillas',
        description: 'Un afiliado por fila con todo su dato de censo (puesto, mesa, localidad). Filtra por Coordinador, Líder, Departamento y Municipio — sale una hoja por Líder, lista para imprimir.',
        Component: DetailedRosterReport,
      },
    ],
  },
  {
    id: 'master',
    label: 'Listados Maestros',
    hint: 'Catálogos simples',
    Icon: IdCardIcon,
    accent: 'purple',
    reports: [
      {
        id: 'credentials',
        label: 'Credenciales',
        description: 'Quién tiene acceso hoy al sistema y con qué rol (sin contraseñas).',
        Component: CredentialsReport,
      },
    ],
  },
  {
    id: 'quality',
    label: 'Calidad de Datos',
    hint: 'Para corregir problemas, no para reportar avance',
    Icon: AlertTriangleIcon,
    accent: 'red',
    reports: [
      {
        id: 'claims',
        label: 'Cruces',
        description: 'Cédulas que más de un líder intentó subir: quién se la quedó y quién no.',
        Component: ClaimsSystemReport,
      },
      {
        id: 'notfound',
        label: 'No encontrados en censo',
        description: 'Afiliados cuya cédula no cruzó contra el censo — puede ser un error de digitación.',
        Component: NotFoundReport,
      },
    ],
  },
]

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

// hideReportIds: para el rol Supervisor (acceso a Informes, pero no a
// Credenciales) — quita esos informes puntuales de las categorías, y la
// categoría entera si se queda sin ninguno (ej. "Listados Maestros").
function ReportsPanel({ hideReportIds = [] }) {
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

  const [activeCategory, setActiveCategory] = useState(categories[0].id)
  const [activeReportId, setActiveReportId] = useState(categories[0].reports[0].id)
  const [search, setSearch] = useState('')
  const [recentIds, setRecentIds] = useState(loadRecent)

  const activeReport = allReports.find((r) => r.id === activeReportId) || allReports[0]
  const ActiveComponent = activeReport.Component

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

  function selectReport(report) {
    setActiveReportId(report.id)
    setActiveCategory(report.categoryId)
    setSearch('')
    setRecentIds((prev) => {
      const next = [report.id, ...prev.filter((id) => id !== report.id)].slice(0, MAX_RECENT)
      saveRecent(next)
      return next
    })
  }

  function selectCategory(cat) {
    setActiveCategory(cat.id)
    setActiveReportId(cat.reports[0].id)
  }

  const category = categories.find((c) => c.id === activeCategory) || categories[0]
  const visibleReports =
    searchResults ??
    category.reports.map((r) => ({ ...r, categoryId: category.id, categoryLabel: category.label, accent: category.accent, Icon: category.Icon }))

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-1">Informes</h2>
      <p className="text-sm text-gray-600 mb-4">Genera reportes descargables en Excel o PDF, listos para imprimir.</p>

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

      {!search && recentReports.length > 0 && (
        <div className="mb-4">
          <p className="text-xs font-medium text-gray-500 mb-1.5">Usados recientemente</p>
          <div className="flex gap-2 flex-wrap">
            {recentReports.map((r) => (
              <button
                key={r.id}
                onClick={() => selectReport(r)}
                className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                  activeReportId === r.id ? 'bg-purple-600 text-white border-purple-600' : 'bg-white text-gray-600 border-gray-200 hover:border-purple-300'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {!search && (
        <div className="flex gap-1 mb-2 bg-gray-200 rounded-lg p-1 w-fit flex-wrap">
          {categories.map((cat) => {
            const isActive = activeCategory === cat.id
            const isAlert = cat.accent === 'red'
            return (
              <button
                key={cat.id}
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
          <ReportCard key={r.id} report={r} active={activeReportId === r.id} onSelect={selectReport} />
        ))}
        {searchResults && searchResults.length === 0 && (
          <p className="text-sm text-gray-400 col-span-full py-4 text-center">No hay informes que coincidan con "{search}"</p>
        )}
      </div>

      <ActiveComponent />
    </div>
  )
}

export default ReportsPanel
