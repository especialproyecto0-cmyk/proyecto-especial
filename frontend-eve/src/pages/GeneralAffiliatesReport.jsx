import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { useCampaignHas } from '../hooks/campaignContext.js'
import { PHOTO_COLUMNS, omitColumns, omitColumnsInGroups } from '../utils/photoColumns.js'
import { getReportAffiliates } from '../utils/reportData.js'
import GroupSelect from './GroupSelect.jsx'
import { scopeByGroup, groupLabel } from '../utils/groupScope.js'

function GeneralAffiliatesReport() {
  // Campaña Edil: sin fotos, así que sin sus columnas (ver utils/photoColumns.js).
  const hiddenColumns = useCampaignHas('photos') ? [] : PHOTO_COLUMNS
  const [allAffiliates, setAffiliates] = useState([])
  const [loading, setLoading] = useState(true)
  const [format, setFormat] = useState('combined')
  const [groupCode, setGroupCode] = useState('')
  const [groups, setGroups] = useState([])

  const affiliates = useMemo(() => scopeByGroup({ affiliates: allAffiliates }, groupCode).affiliates, [allAffiliates, groupCode])

  useEffect(() => {
    getReportAffiliates(api).then((res) => {
      setAffiliates(res.data)
      setLoading(false)
    })
  }, [])

  function statusLabel(status) {
    const labels = { pending: 'Sin foto', uploaded: 'Por validar', approved: 'Aprobado', rejected: 'Rechazado' }
    return labels[status] || status
  }

  function crossStatusLabel(status) {
    const labels = { found: 'Encontrado en censo', not_found: 'No encontrado en censo', not_crossed: 'Sin cruzar' }
    return labels[status] || status
  }

  function formatDate(dateString) {
    if (!dateString) return ''
    return new Date(dateString).toLocaleString('es-CO')
  }

  // ---- Todo junto: una sola tabla con TODOS los afiliados del sistema ----
  function buildCombinedRows() {
    const grand = { total: 0, approved: 0, rejected: 0, uploaded: 0, noPhoto: 0, found: 0, notFound: 0, notCrossed: 0 }

    const rows = affiliates.map((a, index) => {
      grand.total++
      if (a.photoStatus === 'approved') grand.approved++
      if (a.photoStatus === 'rejected') grand.rejected++
      if (a.photoStatus === 'uploaded') grand.uploaded++
      if (a.photoStatus === 'pending') grand.noPhoto++
      if (a.crossStatus === 'found') grand.found++
      if (a.crossStatus === 'not_found') grand.notFound++
      if (a.crossStatus === 'not_crossed') grand.notCrossed++

      return {
        '#': index + 1,
        'CC Coordinador': a.leader?.coordinator?.personCedula || '',
        'Nombre Coordinador': a.leader?.coordinator?.person
          ? `${a.leader.coordinator.person.firstName} ${a.leader.coordinator.person.lastName}`
          : '',
        'CC Líder': a.leaderCedula || '',
        'Nombre Líder': a.leader?.person ? `${a.leader.person.firstName} ${a.leader.person.lastName}` : '',
        'CC Afiliado': a.personCedula,
        'Nombre Afiliado': `${a.person.firstName} ${a.person.lastName}`,
        Teléfono: a.person.phone || '',
        Dirección: a.person.address || '',
        Barrio: a.person.neighborhood || '',
        'Ciudad (residencia)': a.person.municipality || '',
        'Estado de foto': statusLabel(a.photoStatus),
        'Fecha de subida': formatDate(a.uploadedAt),
        'Fecha de revisión': formatDate(a.reviewedAt),
        'Estado en censo': crossStatusLabel(a.crossStatus),
        'Puesto de votación': a.votingPlace || '',
        Mesa: a.votingTable || '',
      }
    })

    if (rows.length > 0) {
      rows.push({
        '#': '',
        'CC Coordinador': '',
        'Nombre Coordinador': '',
        'CC Líder': '',
        'Nombre Líder': '',
        'CC Afiliado': '',
        'Nombre Afiliado': `TOTAL GENERAL: ${grand.total} afiliados`,
        Teléfono: '',
        Dirección: '',
        Barrio: '',
        'Ciudad (residencia)': '',
        'Estado de foto': `${grand.approved} aprob. / ${grand.rejected} rech. / ${grand.uploaded} por validar / ${grand.noPhoto} sin foto`,
        'Fecha de subida': '',
        'Fecha de revisión': '',
        'Estado en censo': `${grand.found} en censo / ${grand.notFound} no en censo / ${grand.notCrossed} sin cruzar`,
        'Puesto de votación': '',
        Mesa: '',
      })
    }

    return rows
  }

  // ---- Por coordinador: cada coordinador en su propia hoja/página, con todos sus afiliados (de todos sus líderes) ----
  function buildGroups() {
    const coordinatorMap = new Map() // cedula -> { coordName, rows: [], grand: {...} }

    affiliates.forEach((a) => {
      const coord = a.leader?.coordinator
      const coordCedula = coord?.personCedula || 'sin-coordinador'
      const coordName = coord?.person ? `${coord.person.firstName} ${coord.person.lastName}` : 'Sin coordinador'

      if (!coordinatorMap.has(coordCedula)) {
        coordinatorMap.set(coordCedula, {
          coordName,
          coordCedula,
          rows: [],
          grand: { approved: 0, rejected: 0, uploaded: 0, noPhoto: 0, found: 0, notFound: 0, notCrossed: 0 },
        })
      }

      const entry = coordinatorMap.get(coordCedula)
      if (a.photoStatus === 'approved') entry.grand.approved++
      if (a.photoStatus === 'rejected') entry.grand.rejected++
      if (a.photoStatus === 'uploaded') entry.grand.uploaded++
      if (a.photoStatus === 'pending') entry.grand.noPhoto++
      if (a.crossStatus === 'found') entry.grand.found++
      if (a.crossStatus === 'not_found') entry.grand.notFound++
      if (a.crossStatus === 'not_crossed') entry.grand.notCrossed++

      entry.rows.push({
        '#': entry.rows.length + 1,
        'CC Líder': a.leaderCedula || '',
        'Nombre Líder': a.leader?.person ? `${a.leader.person.firstName} ${a.leader.person.lastName}` : '',
        'CC Afiliado': a.personCedula,
        'Nombre Afiliado': `${a.person.firstName} ${a.person.lastName}`,
        Teléfono: a.person.phone || '',
        'Estado de foto': statusLabel(a.photoStatus),
        'Estado en censo': crossStatusLabel(a.crossStatus),
      })
    })

    return Array.from(coordinatorMap.values()).map((entry) => {
      const rows = [...entry.rows]
      if (rows.length > 0) {
        rows.push({
          '#': '',
          'CC Líder': '',
          'Nombre Líder': '',
          'CC Afiliado': '',
          'Nombre Afiliado': 'TOTAL',
          Teléfono: '',
          'Estado de foto': `${entry.grand.approved} aprob. / ${entry.grand.rejected} rech. / ${entry.grand.uploaded} por validar / ${entry.grand.noPhoto} sin foto`,
          'Estado en censo': `${entry.grand.found} en censo / ${entry.grand.notFound} no en censo / ${entry.grand.notCrossed} sin cruzar`,
        })
      }

      return {
        sheetName: `${entry.coordName} ${entry.coordCedula.slice(-4)}`,
        sectionTitle: `Coordinador: ${entry.coordName} (CC ${entry.coordCedula}) — ${entry.rows.length} afiliados`,
        rows,
      }
    })
  }

  async function handleDownloadExcel() {
    const { exportToExcel, exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
    if (format === 'combined') {
      exportToExcel(omitColumns(buildCombinedRows(), hiddenColumns), 'Afiliados', `reporte_general_afiliados_${todayStamp()}.xlsx`)
    } else {
      exportGroupedToExcel(omitColumnsInGroups(buildGroups(), hiddenColumns), `reporte_general_afiliados_${todayStamp()}.xlsx`)
    }
  }

  async function handleDownloadPdf() {
    const { exportToPdf, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
    if (format === 'combined') {
      exportToPdf(`Reporte General de Afiliados — ${groupLabel(groups, groupCode)}`, omitColumns(buildCombinedRows(), hiddenColumns), `reporte_general_afiliados_${todayStamp()}.pdf`)
    } else {
      exportGroupedToPdf(`Reporte General de Afiliados — ${groupLabel(groups, groupCode)}`, omitColumnsInGroups(buildGroups(), hiddenColumns), `reporte_general_afiliados_${todayStamp()}.pdf`)
    }
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Reporte general de Afiliados</p>
      <p className="text-xs text-gray-500 mb-3">
        La cadena completa (Coordinador → Líder → Afiliado) con todos sus datos y estado de verificación.{' '}
        {affiliates.length} afiliados{groupCode ? ' en este grupo' : ' en el sistema'}.
      </p>

      <div className="mb-3">
        <GroupSelect value={groupCode} onChange={setGroupCode} onGroupsLoaded={setGroups} />
      </div>

      <div className="flex gap-4 mb-3 text-sm">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name="generalFormat" checked={format === 'combined'} onChange={() => setFormat('combined')} className="accent-purple-600" />
          <span className="text-gray-700">Todo junto (una sola tabla)</span>
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name="generalFormat" checked={format === 'separate'} onChange={() => setFormat('separate')} className="accent-purple-600" />
          <span className="text-gray-700">Por coordinador (hoja/página aparte)</span>
        </label>
      </div>

      <div className="flex gap-2">
        <button
          onClick={handleDownloadExcel}
          disabled={affiliates.length === 0}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          Descargar Excel
        </button>
        <button
          onClick={handleDownloadPdf}
          disabled={affiliates.length === 0}
          className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
        >
          Descargar PDF
        </button>
      </div>
    </div>
  )
}

export default GeneralAffiliatesReport