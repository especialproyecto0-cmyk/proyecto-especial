import { useState } from 'react'
import GeneralSummaryReport from './GeneralSummaryReport.jsx'
import DistributionReport from './DistributionReport.jsx'
import NotFoundReport from './NotFoundReport.jsx'
import CoordinatorVotingReport from './CoordinatorVotingReport.jsx'
import CoordinatorLocalityReport from './CoordinatorLocalityReport.jsx'

function ElectoralPanel() {
  const [activeReport, setActiveReport] = useState('summary')

  const tabs = [
    { id: 'summary', label: 'Resumen General' },
    { id: 'distribution', label: 'Distribución por Puesto' },
    { id: 'locality', label: 'Coordinador por Localidad' },
    { id: 'notfound', label: 'No encontrados en censo' },
    { id: 'byCoordinator', label: 'Por Coordinador (dónde vota)' },
  ]

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-1">Estadísticas Electorales</h2>
      <p className="text-sm text-gray-600 mb-4">
        Análisis basado en el cruce contra el censo — dónde vota tu gente y quiénes no aparecen.
      </p>

      <div className="flex gap-1 mb-4 bg-gray-200 rounded-lg p-1 w-fit flex-wrap">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveReport(tab.id)}
            className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
              activeReport === tab.id
                ? 'bg-white text-gray-800 shadow-sm font-medium'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeReport === 'summary' && <GeneralSummaryReport />}
      {activeReport === 'distribution' && <DistributionReport />}
      {activeReport === 'locality' && <CoordinatorLocalityReport />}
      {activeReport === 'notfound' && <NotFoundReport />}
      {activeReport === 'byCoordinator' && <CoordinatorVotingReport />}
    </div>
  )
}

export default ElectoralPanel