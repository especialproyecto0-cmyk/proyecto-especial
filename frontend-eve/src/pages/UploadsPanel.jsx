import { lazy, Suspense } from 'react'
import SubTabs from './SubTabs.jsx'
import { useCampaignHas } from '../hooks/campaignContext.js'

const ExcelUploadCard = lazy(() => import('./ExcelUploadCard.jsx'))
const CoordinatorsUploadWithGroup = lazy(() => import('./CoordinatorsUploadWithGroup.jsx'))
const LeadersUploadWithCoordinator = lazy(() => import('./LeadersUploadWithCoordinator.jsx'))
const AffiliatesSimpleUpload = lazy(() => import('./AffiliatesSimpleUpload.jsx'))
const ManualCreatePanel = lazy(() => import('./ManualCreatePanel.jsx'))
const ExportPanel = lazy(() => import('./ExportPanel.jsx'))
const DigitizersPanel = lazy(() => import('./DigitizersPanel.jsx'))
const PersonPhotosPanel = lazy(() => import('./PersonPhotosPanel.jsx'))

const TABS = [
  { id: 'excel', label: 'Por Excel' },
  { id: 'manual', label: 'Manual (uno por uno)' },
  { id: 'digitizers', label: 'Digitadores' },
  { id: 'photos', label: 'Fotos de personas' },
  { id: 'export', label: 'Exportar' },
]

// Cargas y exportes (solo Admin) — la sub-pestaña viene de la URL (#/cargas/excel).
// «Fotos de personas» (la foto de cada persona) sale en todas, también en las Edil.
// onVerifyCount: el número del menú (lo que solo el admin puede verificar, ver DigitizersPanel)
function UploadsPanel({ subTab, onSelectSubTab, onVerifyCount }) {
  const hasPhotos = useCampaignHas('personPhotos')
  const tabs = hasPhotos ? TABS : TABS.filter((t) => t.id !== 'photos')
  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-4">Cargas y exportes</h2>
      <SubTabs tabs={tabs} active={subTab} onSelect={onSelectSubTab} />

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

        {subTab === 'digitizers' && <DigitizersPanel onVerifyCount={onVerifyCount} />}

        {subTab === 'photos' && hasPhotos && <PersonPhotosPanel />}

        {subTab === 'export' && <ExportPanel />}
      </Suspense>
    </div>
  )
}

export default UploadsPanel
