import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { useCampaignHas } from '../hooks/campaignContext.js'
import useConfirm from '../hooks/useConfirm.jsx'
import useCoordinatorAffiliates from '../hooks/useCoordinatorAffiliates.js'
import { PHOTO_COLUMNS, omitColumns, omitColumnsInGroups } from '../utils/photoColumns.js'
import GroupSelect from './GroupSelect.jsx'
import PersonPicker from './PersonPicker.jsx'
import ScopeStatus from './ScopeStatus.jsx'
import { scopeByGroup, groupLabel } from '../utils/groupScope.js'
import { bigSelectionQuestion, countsByCoordinator } from '../utils/coordinatorScope.js'
import { plural } from '../utils/plural.js'
import SortControls from './SortControls.jsx'
import useReportSort from '../hooks/useReportSort.js'
import { lastNameFirst, personName, sortRows } from '../utils/reportSort.js'
import { affiliateSortFields, groupSortFields, orderLine } from '../utils/reportSortFields.js'
import { searchMatcher } from '../utils/search.js'

const CROSS_FILTERS = { all: 'Todos', found: 'Encontrados en el censo', not_found: 'No encontrados en el censo', not_crossed: 'Sin cruzar todavía' }
const PHOTO_FILTERS = { all: 'Todas', approved: 'Aprobadas', uploaded: 'Por validar', rejected: 'Rechazadas', pending: 'Sin foto' }

// Orden: los coordinadores (cuando va uno por hoja) y los afiliados
const COORD_FIELDS = groupSortFields()
const AFF_FIELDS = { photos: affiliateSortFields(), noPhotos: affiliateSortFields({ photos: false }) }
const levelsFor = (fields) => ({
  grupos: { fields: COORD_FIELDS, initial: 'nombre' },
  orden: { fields, initial: 'lider' },
  orden2: { fields, initial: 'apellido' },
})
const LEVELS = { photos: levelsFor(AFF_FIELDS.photos), noPhotos: levelsFor(AFF_FIELDS.noPhotos) }

function GeneralAffiliatesReport() {
  // Campaña Edil: sin fotos, así que sin sus columnas (ver utils/photoColumns.js).
  const hasPhotos = useCampaignHas('photos')
  const hiddenColumns = hasPhotos ? [] : PHOTO_COLUMNS
  const affFields = hasPhotos ? AFF_FIELDS.photos : AFF_FIELDS.noPhotos
  const [allCoordinators, setCoordinators] = useState([])
  const [leaders, setLeaders] = useState([])
  const [leaderCounts, setLeaderCounts] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [format, setFormat] = useState('combined')
  const [groupCode, setGroupCode] = useState('')
  const [groups, setGroups] = useState([])
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState(() => new Set())
  const [crossFilter, setCrossFilter] = useState('all')
  const [photoFilter, setPhotoFilter] = useState('all')
  const [confirm, confirmDialog] = useConfirm()
  const sort = useReportSort('affiliates', LEVELS[hasPhotos ? 'photos' : 'noPhotos'])
  const personSpecs = [sort.values.orden, sort.values.orden2]
  const byLastName = lastNameFirst(personSpecs)
  const nameHeader = byLastName ? 'Afiliado (apellidos, nombres)' : 'Nombre Afiliado'

  // Primero de quién (punto 68): solo se baja la gente de los coordinadores marcados
  const scope = useCoordinatorAffiliates(allCoordinators, selected)
  const countByCoordinator = useMemo(() => countsByCoordinator(leaders, leaderCounts), [leaders, leaderCounts])
  const coordinators = useMemo(() => scopeByGroup({ coordinators: allCoordinators }, groupCode).coordinators, [allCoordinators, groupCode])
  const pickable = useMemo(() => {
    const match = searchMatcher(search)
    if (!match) return coordinators
    return coordinators.filter((c) => match(c.person.firstName, c.person.lastName, c.personCedula))
  }, [coordinators, search])

  // Antes de traer mucho, la ventana de la app (más de 50 mil afiliados)
  async function changeSelection(next) {
    const question = bigSelectionQuestion(next, selected, { coordinators: allCoordinators, countByCoordinator })
    if (question && !(await confirm(question))) return
    setSelected(next)
  }

  function handleGroupChange(code) {
    setGroupCode(code)
    setSelected(new Set())
  }

  // Los filtros. Se ordena solo al armar el Excel o el PDF (punto 68): ordenar a toda la campaña con cada
  // cambio de filtro u orden dejaba la pantalla quieta (el celular, más de 10 s)
  const affiliates = useMemo(
    () =>
      scope.affiliates.filter(
        (a) => (crossFilter === 'all' || a.crossStatus === crossFilter) && (photoFilter === 'all' || a.photoStatus === photoFilter),
      ),
    [scope.affiliates, crossFilter, photoFilter],
  )
  const sortedAffiliates = () => sortRows(affiliates, personSpecs, affFields, (a) => a.personCedula)

  useEffect(() => {
    Promise.all([api.get('/coordinators'), api.get('/leaders'), api.get('/affiliates/counts-by-leader')])
      .then(([c, l, counts]) => {
        setCoordinators(c.data)
        setLeaders(l.data)
        setLeaderCounts(counts.data)
      })
      .catch(() => setLoadError('No se pudo abrir el informe. Revisa tu conexión e inténtalo de nuevo.'))
      .finally(() => setLoading(false))
  }, [])

  // Para el título del PDF: de quién es
  function whoLabel() {
    if (selected.size === 1) {
      const only = allCoordinators.find((c) => selected.has(c.personCedula))
      if (only) return personName(only.person)
    }
    if (selected.size === allCoordinators.length) return groupLabel(groups, '')
    const many = plural(selected.size, 'coordinador', 'coordinadores')
    return groupCode ? `${groupLabel(groups, groupCode)} · ${many}` : many
  }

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

    const rows = sortedAffiliates().map((a, index) => {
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
        [nameHeader]: personName(a.person, byLastName),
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
        [nameHeader]: `TOTAL GENERAL: ${grand.total} afiliados`,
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

    sortedAffiliates().forEach((a) => {
      const coord = a.leader?.coordinator
      const coordCedula = coord?.personCedula || 'sin-coordinador'
      const coordName = coord?.person ? `${coord.person.firstName} ${coord.person.lastName}` : 'Sin coordinador'

      if (!coordinatorMap.has(coordCedula)) {
        coordinatorMap.set(coordCedula, {
          person: coord?.person,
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
        [nameHeader]: personName(a.person, byLastName),
        Teléfono: a.person.phone || '',
        'Estado de foto': statusLabel(a.photoStatus),
        'Estado en censo': crossStatusLabel(a.crossStatus),
      })
    })

    const ordered = sortRows(
      Array.from(coordinatorMap.values()).map((entry) => ({ ...entry, cedula: entry.coordCedula, count: entry.rows.length })),
      [sort.values.grupos],
      COORD_FIELDS,
      (entry) => entry.coordCedula,
    )
    return ordered.map((entry) => {
      const rows = [...entry.rows]
      if (rows.length > 0) {
        rows.push({
          '#': '',
          'CC Líder': '',
          'Nombre Líder': '',
          'CC Afiliado': '',
          [nameHeader]: 'TOTAL',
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

  // Filtros y orden en palabras, para que la hoja impresa diga qué es
  function pdfSubtitle() {
    const filters = [crossFilter !== 'all' && CROSS_FILTERS[crossFilter], photoFilter !== 'all' && `Foto: ${PHOTO_FILTERS[photoFilter]}`].filter(Boolean)
    return [
      filters.length > 0 && `Filtro: ${filters.join(' · ')}`,
      orderLine([
        ...(format === 'separate' ? [{ who: 'coordinadores', specs: [sort.values.grupos], fields: COORD_FIELDS }] : []),
        { who: format === 'separate' ? 'afiliados' : undefined, specs: personSpecs, fields: affFields },
      ]),
    ].filter(Boolean)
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
    const options = { subtitle: pdfSubtitle() }
    if (format === 'combined') {
      exportToPdf(`Reporte General de Afiliados — ${whoLabel()}`, omitColumns(buildCombinedRows(), hiddenColumns), `reporte_general_afiliados_${todayStamp()}.pdf`, options)
    } else {
      exportGroupedToPdf(`Reporte General de Afiliados — ${whoLabel()}`, omitColumnsInGroups(buildGroups(), hiddenColumns), `reporte_general_afiliados_${todayStamp()}.pdf`, options)
    }
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>
  if (loadError) return <div className="p-4 text-center text-red-600">{loadError}</div>

  const filtered = crossFilter !== 'all' || photoFilter !== 'all'
  const ready = selected.size > 0 && !scope.loading && !scope.error

  return (
    <div className="bg-white rounded-lg shadow p-4">
      {confirmDialog}
      <p className="font-medium text-gray-800 mb-1">Reporte general de Afiliados</p>
      <p className="text-xs text-gray-500 mb-3">La cadena completa (Coordinador → Líder → Afiliado) con todos sus datos y estado de verificación.</p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
        {/* 1 · De quién (punto 68): solo se baja la gente de los coordinadores marcados */}
        <section aria-labelledby="ga-who">
          <p id="ga-who" className="text-sm font-semibold text-gray-800">
            1 · ¿De qué coordinadores?
          </p>
          <p className="text-xs text-gray-500 mb-2">Solo se baja la gente de los que marques.</p>
          <div className="flex flex-wrap gap-2 mb-2">
            <GroupSelect value={groupCode} onChange={handleGroupChange} onGroupsLoaded={setGroups} />
            <input
              type="text"
              aria-label="Buscar coordinador"
              placeholder="Buscar coordinador..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 min-w-40 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
            />
          </div>
          <PersonPicker
            people={pickable}
            selected={selected}
            onChange={changeSelection}
            detail={(c) => plural(countByCoordinator.get(c.personCedula) ?? 0, 'afiliado', 'afiliados')}
            listClassName="max-h-72"
          />
        </section>

        {/* 2 · Filtros y descarga: con la gente ya traída */}
        <section aria-labelledby="ga-filters">
          <p id="ga-filters" className="text-sm font-semibold text-gray-800 mb-2">
            2 · Filtros y descarga
          </p>
          <ScopeStatus
            className="mb-3"
            count={selected.size}
            loading={scope.loading}
            error={scope.error}
            onRetry={scope.retry}
            total={scope.affiliates.length}
          />
          {ready && filtered && (
            <p className="text-sm text-gray-600 mb-3">
              Con estos filtros: <span className="font-medium text-gray-800">{plural(affiliates.length, 'afiliado', 'afiliados')}</span>.
            </p>
          )}

          <div className="flex flex-wrap items-end gap-3 mb-3">
            <div>
              <label className="block text-xs text-gray-500 mb-1">Estado en censo</label>
              <select
                value={crossFilter}
                onChange={(e) => setCrossFilter(e.target.value)}
                className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
              >
                {Object.entries(CROSS_FILTERS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            {hasPhotos && (
              <div>
                <label className="block text-xs text-gray-500 mb-1">Estado de foto</label>
                <select
                  value={photoFilter}
                  onChange={(e) => setPhotoFilter(e.target.value)}
                  className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
                >
                  {Object.entries(PHOTO_FILTERS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            )}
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

          <SortControls
            className="mb-3"
            sort={sort}
            rows={[
              ...(format === 'separate' ? [{ level: 'grupos', label: 'Coordinadores por', fields: COORD_FIELDS }] : []),
              { level: 'orden', label: format === 'separate' ? 'Afiliados por' : 'Ordenar por', fields: affFields },
              { level: 'orden2', label: 'luego por', fields: affFields, optional: true },
            ]}
          />

          <div className="flex gap-2">
            <button
              onClick={handleDownloadExcel}
              disabled={!ready || affiliates.length === 0}
              className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
            >
              Ver Excel
            </button>
            <button
              onClick={handleDownloadPdf}
              disabled={!ready || affiliates.length === 0}
              className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
            >
              Ver PDF
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}

export default GeneralAffiliatesReport