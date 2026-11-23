import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { useCampaignHas } from '../hooks/campaignContext.js'
import { PHOTO_COLUMNS, omitColumns, omitColumnsInGroups } from '../utils/photoColumns.js'
import { getReportAffiliates } from '../utils/reportData.js'
import { affiliatesByLeader, affiliatesOf } from '../utils/byLeader.js'
import GroupSelect from './GroupSelect.jsx'
import { scopeByGroup } from '../utils/groupScope.js'
import PersonPicker from './PersonPicker.jsx'
import SortControls from './SortControls.jsx'
import useReportSort from '../hooks/useReportSort.js'
import { lastNameFirst, personName, sortRows } from '../utils/reportSort.js'
import { affiliateSortFields, groupSortFields, orderLine } from '../utils/reportSortFields.js'

// Orden: los líderes elegidos y la gente de cada uno
const LEADER_FIELDS = groupSortFields({ withCoordinator: true })
const AFF_FIELDS = { photos: affiliateSortFields({ coordinator: false }), noPhotos: affiliateSortFields({ coordinator: false, photos: false }) }
const levelsFor = (fields) => ({
  grupos: { fields: LEADER_FIELDS, initial: 'coordinador' },
  orden: { fields, initial: 'apellido' },
  orden2: { fields, initial: '' },
})
const LEVELS = { photos: levelsFor(AFF_FIELDS.photos), noPhotos: levelsFor(AFF_FIELDS.noPhotos) }

function LeadersReport() {
  // Campaña Edil: sin fotos, así que sin sus columnas (ver utils/photoColumns.js).
  const hasPhotos = useCampaignHas('photos')
  const hiddenColumns = hasPhotos ? [] : [...PHOTO_COLUMNS, 'Estado']
  const affFields = hasPhotos ? AFF_FIELDS.photos : AFF_FIELDS.noPhotos
  const sort = useReportSort('leaders', LEVELS[hasPhotos ? 'photos' : 'noPhotos'])
  const personSpecs = [sort.values.orden, sort.values.orden2]
  const byLastName = lastNameFirst(personSpecs)
  const leaderByLastName = lastNameFirst([sort.values.grupos])
  const nameHeader = byLastName ? 'Afiliado (apellidos, nombres)' : 'Nombre Afiliado'
  const [allLeaders, setLeaders] = useState([])
  const [allAffiliates, setAffiliates] = useState([])
  const [allCoordinators, setCoordinators] = useState([])
  const [loading, setLoading] = useState(true)
  const [groupCode, setGroupCode] = useState('')

  const { coordinators, leaders, affiliates } = useMemo(
    () => scopeByGroup({ coordinators: allCoordinators, leaders: allLeaders, affiliates: allAffiliates }, groupCode),
    [allCoordinators, allLeaders, allAffiliates, groupCode],
  )
  // Los afiliados de cada líder, una sola vez (ver utils/byLeader.js)
  const byLeader = useMemo(() => affiliatesByLeader(affiliates), [affiliates])

  function handleGroupChange(code) {
    setGroupCode(code)
    setCoordinatorFilter('todos')
    setSelected(new Set())
  }

  const [search, setSearch] = useState('')
  const [coordinatorFilter, setCoordinatorFilter] = useState('todos')
  const [selected, setSelected] = useState(new Set())
  const [format, setFormat] = useState('combined')

  useEffect(() => {
    Promise.all([api.get('/leaders'), getReportAffiliates(api), api.get('/coordinators')]).then(
      ([leadersRes, affiliatesRes, coordsRes]) => {
        setLeaders(leadersRes.data)
        setAffiliates(affiliatesRes.data)
        setCoordinators(coordsRes.data)
        setLoading(false)
      },
    )
  }, [])

  const filteredLeaders = leaders
    .filter((l) => coordinatorFilter === 'todos' || l.coordinatorCedula === coordinatorFilter)
    .filter((l) => {
      if (search === '') return true
      const fullName = `${l.person.firstName} ${l.person.lastName}`.toLowerCase()
      return fullName.includes(search.toLowerCase()) || l.personCedula.includes(search)
    })



  function statusLabel(status) {
    const labels = { pending: 'Sin foto', uploaded: 'Por validar', approved: 'Aprobado', rejected: 'Rechazado' }
    return labels[status] || status
  }

  // Los líderes elegidos y su gente, en el orden elegido
  function orderedTargets() {
    const targets = leaders
      .filter((l) => selected.has(l.personCedula))
      .map((leader) => {
        const coord = coordinators.find((c) => c.personCedula === leader.coordinatorCedula)
        const own = affiliatesOf(byLeader, leader.personCedula)
        return {
          leader,
          coord,
          cedula: leader.personCedula,
          person: leader.person,
          coordName: coord ? personName(coord.person) : '',
          count: own.length,
          affiliates: sortRows(own, personSpecs, affFields, (a) => a.personCedula),
        }
      })
    return sortRows(targets, [sort.values.grupos], LEADER_FIELDS, (t) => t.cedula)
  }

  // ---- Todo junto: una tabla con los afiliados de TODOS los líderes seleccionados ----
  function buildCombinedRows() {
    const rows = []
    let counter = 0
    const grand = { total: 0, approved: 0, rejected: 0, uploaded: 0, noPhoto: 0 }

    orderedTargets().forEach(({ leader, coord, affiliates: leaderAffiliates }) => {
      leaderAffiliates.forEach((a) => {
        counter++
        grand.total++
        if (a.photoStatus === 'approved') grand.approved++
        if (a.photoStatus === 'rejected') grand.rejected++
        if (a.photoStatus === 'uploaded') grand.uploaded++
        if (a.photoStatus === 'pending') grand.noPhoto++

        rows.push({
          '#': counter,
          'CC Coordinador': coord?.personCedula || '',
          'Nombre Coordinador': coord ? personName(coord.person) : '',
          'CC Líder': leader.personCedula,
          'Nombre Líder': personName(leader.person, leaderByLastName),
          'CC Afiliado': a.personCedula,
          [nameHeader]: personName(a.person, byLastName),
          Teléfono: a.person.phone || '',
          Estado: statusLabel(a.photoStatus),
        })
      })
    })

    if (rows.length > 0) {
      rows.push({
        '#': '',
        'CC Coordinador': '',
        'Nombre Coordinador': '',
        'CC Líder': '',
        'Nombre Líder': '',
        'CC Afiliado': '',
        [nameHeader]: `TOTAL: ${grand.total} afiliados`,
        Teléfono: '',
        Estado: `${grand.approved} aprob. / ${grand.rejected} rech. / ${grand.uploaded} por validar / ${grand.noPhoto} sin foto`,
      })
    }

    return rows
  }

  // ---- Por líder: cada líder seleccionado en su propia hoja/página ----
  function buildGroups() {
    return orderedTargets().map(({ leader, coord, affiliates: leaderAffiliates }) => {
      const leaderName = personName(leader.person, leaderByLastName)

      const grand = { approved: 0, rejected: 0, uploaded: 0, noPhoto: 0 }

      const rows = leaderAffiliates.map((a, index) => {
        if (a.photoStatus === 'approved') grand.approved++
        if (a.photoStatus === 'rejected') grand.rejected++
        if (a.photoStatus === 'uploaded') grand.uploaded++
        if (a.photoStatus === 'pending') grand.noPhoto++

        return {
          '#': index + 1,
          'CC Afiliado': a.personCedula,
          [nameHeader]: personName(a.person, byLastName),
          Teléfono: a.person.phone || '',
          Estado: statusLabel(a.photoStatus),
        }
      })

      if (rows.length > 0) {
        rows.push({
          '#': '',
          'CC Afiliado': '',
          [nameHeader]: 'TOTAL',
          Teléfono: '',
          Estado: `${grand.approved} aprob. / ${grand.rejected} rech. / ${grand.uploaded} por validar / ${grand.noPhoto} sin foto`,
        })
      }

      return {
        sheetName: `${leaderName} ${leader.personCedula.slice(-4)}`,
        sectionTitle: `Líder: ${leaderName} (CC ${leader.personCedula}) — Coordinador: ${coord ? personName(coord.person) : '—'} — ${leaderAffiliates.length} afiliados`,
        rows,
      }
    })
  }

  async function handleDownloadExcel() {
    const { exportToExcel, exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
    if (format === 'combined') {
      exportToExcel(omitColumns(buildCombinedRows(), hiddenColumns), 'Líderes', `reporte_lideres_${todayStamp()}.xlsx`)
    } else {
      exportGroupedToExcel(omitColumnsInGroups(buildGroups(), hiddenColumns), `reporte_lideres_${todayStamp()}.xlsx`)
    }
  }

  async function handleDownloadPdf() {
    const { exportToPdf, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
    const options = {
      subtitle: orderLine([
        { who: 'líderes', specs: [sort.values.grupos], fields: LEADER_FIELDS },
        { who: 'afiliados', specs: personSpecs, fields: affFields },
      ]),
    }
    if (format === 'combined') {
      exportToPdf('Reporte por Líder', omitColumns(buildCombinedRows(), hiddenColumns), `reporte_lideres_${todayStamp()}.pdf`, options)
    } else {
      exportGroupedToPdf('Reporte por Líder', omitColumnsInGroups(buildGroups(), hiddenColumns), `reporte_lideres_${todayStamp()}.pdf`, options)
    }
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Reporte por Líder</p>
      <p className="text-xs text-gray-500 mb-3">Lista completa de afiliados de cada líder, con su estado de verificación.</p>

      <div className="flex flex-wrap gap-2 mb-2">
        <GroupSelect value={groupCode} onChange={handleGroupChange} />
        <input
          type="text"
          placeholder="Buscar líder..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-w-48 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        />
        <select
          value={coordinatorFilter}
          onChange={(e) => setCoordinatorFilter(e.target.value)}
          className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        >
          <option value="todos">Todos los coordinadores</option>
          {coordinators.map((c) => (
            <option key={c.personCedula} value={c.personCedula}>
              {c.person.firstName} {c.person.lastName}
            </option>
          ))}
        </select>
      </div>

      <PersonPicker people={filteredLeaders} selected={selected} onChange={setSelected} />

      <div className="flex gap-4 mb-3 text-sm">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name="leaderFormat" checked={format === 'combined'} onChange={() => setFormat('combined')} className="accent-purple-600" />
          <span className="text-gray-700">Todo junto (una sola tabla)</span>
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name="leaderFormat" checked={format === 'separate'} onChange={() => setFormat('separate')} className="accent-purple-600" />
          <span className="text-gray-700">Por líder (hoja/página aparte)</span>
        </label>
      </div>

      <SortControls
        className="mb-3"
        sort={sort}
        rows={[
          { level: 'grupos', label: 'Líderes por', fields: LEADER_FIELDS },
          { level: 'orden', label: 'Afiliados por', fields: affFields },
          { level: 'orden2', label: 'luego por', fields: affFields, optional: true },
        ]}
      />

      <div className="flex gap-2">
        <button
          onClick={handleDownloadExcel}
          disabled={selected.size === 0}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          Ver Excel
        </button>
        <button
          onClick={handleDownloadPdf}
          disabled={selected.size === 0}
          className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
        >
          Ver PDF
        </button>
      </div>
    </div>
  )
}

export default LeadersReport