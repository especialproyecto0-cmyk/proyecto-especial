import { lazy, Suspense } from 'react'
import SubTabs from './SubTabs.jsx'

const ExcelUploadCard = lazy(() => import('./ExcelUploadCard.jsx'))
const CoordinatorsUploadWithGroup = lazy(() => import('./CoordinatorsUploadWithGroup.jsx'))
const LeadersUploadWithCoordinator = lazy(() => import('./LeadersUploadWithCoordinator.jsx'))
const AffiliatesSimpleUpload = lazy(() => import('./AffiliatesSimpleUpload.jsx'))
const ManualCreatePanel = lazy(() => import('./ManualCreatePanel.jsx'))
const ExportPanel = lazy(() => import('./ExportPanel.jsx'))
const DigitizersPanel = lazy(() => import('./DigitizersPanel.jsx'))

const TABS = [
  { id: 'excel', label: 'Por Excel' },
  { id: 'manual', label: 'Manual (uno por uno)' },
  { id: 'digitizers', label: 'Digitadores' },
  { id: 'export', label: 'Exportar' },
]

// Cargas y exportes (solo Admin) — la sub-pestaña viene de la URL (#/cargas/excel).
function UploadsPanel({ subTab, onSelectSubTab }) {
  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-4">Cargas y exportes</h2>
      <SubTabs tabs={TABS} active={subTab} onSelect={onSelectSubTab} />

      <Suspense fallback={null}>
        {subTab === 'excel' && (
          <div className="space-y-4">
            {/* Estos 2 exigen elegir el Grupo/Coordinador ANTES de subir el archivo,
                igual que en Elector — así es imposible subir sin la jerarquía completa */}
            <CoordinatorsUploadWithGroup />
            <LeadersUploadWithCoordinator />

            <ExcelUploadCard
              title="Cargar Afiliados — con jerarquía en el Excel"
              endpoint="/affiliates/bulk-upload"
              requiredColumns={['LIDER', 'CEDULA', 'NOMBRES', 'APELLIDOS']}
              optionalColumns={['COORDINA', 'DIRECCION', 'BARRIO', 'CIUDAD', 'TELCELU', 'TELFIJO', 'EMAIL', 'SEXO', 'FECNAC']}
            />

            <AffiliatesSimpleUpload />
          </div>
        )}

        {subTab === 'manual' && <ManualCreatePanel onOpenDigitizers={() => onSelectSubTab('digitizers')} />}

        {subTab === 'digitizers' && <DigitizersPanel />}

        {subTab === 'export' && <ExportPanel />}
      </Suspense>
    </div>
  )
}

export default UploadsPanel
