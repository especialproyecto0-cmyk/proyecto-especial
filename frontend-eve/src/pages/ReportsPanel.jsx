import { useState } from 'react'
import GeneralAffiliatesReport from './GeneralAffiliatesReport.jsx'
import CoordinatorsReport from './CoordinatorsReport.jsx'
import LeadersReport from './LeadersReport.jsx'
import CredentialsReport from './CredentialsReport.jsx'
import ClaimsSystemReport from './ClaimsSystemReport.jsx'
import CoordinatorFullReport from './CoordinatorFullReport.jsx'

function ReportsPanel() {
    const [activeReport, setActiveReport] = useState('general')

    const reportTabs = [
        { id: 'general', label: 'General de Afiliados' },
        { id: 'coordinators', label: 'Por Coordinador' },
        { id: 'leaders', label: 'Por Líder' },
        { id: 'claims', label: 'Cruces' },
        { id: 'full-coordinator', label: 'Informe General por Coordinador' },
        { id: 'credentials', label: 'Credenciales' },
    ]

    return (
        <div>
            <h2 className="text-lg font-bold text-gray-800 mb-1">Informes</h2>
            <p className="text-sm text-gray-600 mb-4">Genera reportes descargables en Excel o PDF, listos para imprimir.</p>

            <div className="flex gap-1 mb-4 bg-gray-200 rounded-lg p-1 w-fit flex-wrap">
                {reportTabs.map((tab) => (
                    <button
                        key={tab.id}
                        onClick={() => setActiveReport(tab.id)}
                        className={`text-sm px-4 py-1.5 rounded-md transition-colors ${activeReport === tab.id
                                ? 'bg-white text-gray-800 shadow-sm font-medium'
                                : 'text-gray-500 hover:text-gray-700'
                            }`}
                    >
                        {tab.label}
                    </button>
                ))}
            </div>

            {activeReport === 'general' && <GeneralAffiliatesReport />}
            {activeReport === 'coordinators' && <CoordinatorsReport />}
            {activeReport === 'leaders' && <LeadersReport />}
            {activeReport === 'claims' && <ClaimsSystemReport />}
            {activeReport === 'full-coordinator' && <CoordinatorFullReport />}
            {activeReport === 'credentials' && <CredentialsReport />}
        </div>
    )
}

export default ReportsPanel