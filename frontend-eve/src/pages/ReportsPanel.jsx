import { useState } from 'react'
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

// Antes "Informes" y "Estadísticas Electorales" eran 2 pestañas distintas en el
// sidebar, con reportes parecidos repartidos entre las dos (¿"Por Coordinador"
// estaba en Informes o en Electorales?). Ahora es una sola, con categorías —
// así todo lo exportable vive en un solo lugar, agrupado por tema.
const CATEGORIES = [
  {
    id: 'general',
    label: 'General',
    reports: [
      { id: 'affiliates', label: 'General de Afiliados', Component: GeneralAffiliatesReport },
      { id: 'credentials', label: 'Credenciales', Component: CredentialsReport },
    ],
  },
  {
    id: 'byPerson',
    label: 'Por Coordinador / Líder',
    reports: [
      { id: 'coordinators', label: 'Por Coordinador', Component: CoordinatorsReport },
      { id: 'leaders', label: 'Por Líder', Component: LeadersReport },
      { id: 'fullCoordinator', label: 'Informe General por Coordinador', Component: CoordinatorFullReport },
      { id: 'claims', label: 'Cruces', Component: ClaimsSystemReport },
    ],
  },
  {
    id: 'census',
    label: 'Censo y Votación',
    reports: [
      { id: 'summary', label: 'Resumen General', Component: GeneralSummaryReport },
      { id: 'coordinatorTotals', label: 'Totales por Coordinador', Component: CoordinatorTotalsReport },
      { id: 'distribution', label: 'Distribución por Puesto', Component: DistributionReport },
      { id: 'locality', label: 'Coordinador por Localidad', Component: CoordinatorLocalityReport },
      { id: 'byCoordinatorVoting', label: 'Por Coordinador (dónde vota)', Component: CoordinatorVotingReport },
      { id: 'notfound', label: 'No encontrados en censo', Component: NotFoundReport },
    ],
  },
]

function ReportsPanel() {
  const [activeCategory, setActiveCategory] = useState(CATEGORIES[0].id)
  const [activeReport, setActiveReport] = useState(CATEGORIES[0].reports[0].id)

  const category = CATEGORIES.find((c) => c.id === activeCategory)
  const report = category.reports.find((r) => r.id === activeReport) || category.reports[0]
  const ActiveComponent = report.Component

  function selectCategory(cat) {
    setActiveCategory(cat.id)
    setActiveReport(cat.reports[0].id)
  }

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-1">Informes</h2>
      <p className="text-sm text-gray-600 mb-4">Genera reportes descargables en Excel o PDF, listos para imprimir.</p>

      <div className="flex gap-1 mb-2 bg-gray-200 rounded-lg p-1 w-fit flex-wrap">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            onClick={() => selectCategory(cat)}
            className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
              activeCategory === cat.id ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="flex gap-1 mb-4 flex-wrap">
        {category.reports.map((r) => (
          <button
            key={r.id}
            onClick={() => setActiveReport(r.id)}
            className={`text-xs px-3 py-1 rounded-full border transition-colors ${
              activeReport === r.id
                ? 'bg-purple-600 text-white border-purple-600'
                : 'bg-white text-gray-600 border-gray-200 hover:border-purple-300'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      <ActiveComponent />
    </div>
  )
}

export default ReportsPanel
